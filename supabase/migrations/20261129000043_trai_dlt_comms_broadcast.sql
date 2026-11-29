-- DronaIQ Phase 5 / 043 — governed TRAI DLT SMS and WhatsApp broadcasts.
-- Provider credentials are encrypted by the server before they reach Postgres.

create table public.comms_channel_configs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null check (channel in ('sms_dlt', 'whatsapp')),
  provider_key text not null check (provider_key in ('msg91', 'textlocal', 'gupshup', 'meta_cloud', 'mock')),
  dlt_entity_id text,
  default_sender_id text,
  whatsapp_phone_number_id text,
  encrypted_api_key text,
  key_last4 text not null default '' check (char_length(key_last4) <= 4),
  encrypted_webhook_secret text,
  webhook_secret_last4 text not null default '' check (char_length(webhook_secret_last4) <= 4),
  is_enabled boolean not null default false,
  quiet_hours_start time not null default '21:00',
  quiet_hours_end time not null default '09:00',
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comms_channel_configs_tenant_id_id unique (tenant_id, id),
  constraint comms_channel_configs_one_per_channel unique (tenant_id, channel),
  constraint comms_channel_configs_provider_channel check (
    (channel = 'sms_dlt' and provider_key in ('msg91', 'textlocal', 'gupshup', 'mock'))
    or (channel = 'whatsapp' and provider_key in ('meta_cloud', 'mock'))
  ),
  constraint comms_channel_configs_dlt_format check (
    channel <> 'sms_dlt' or not is_enabled or
    (dlt_entity_id is not null and dlt_entity_id ~ '^[0-9]{10,25}$'
      and default_sender_id is not null and default_sender_id ~ '^[A-Z0-9]{6}$')
  ),
  constraint comms_channel_configs_whatsapp_id check (
    channel <> 'whatsapp' or not is_enabled or
    (whatsapp_phone_number_id is not null and whatsapp_phone_number_id ~ '^[0-9]{5,24}$')
  ),
  constraint comms_channel_configs_quiet_hours check (quiet_hours_start <> quiet_hours_end),
  constraint comms_channel_configs_ciphertext check (
    (encrypted_api_key is null or encrypted_api_key ~ '^v1\.')
    and (encrypted_webhook_secret is null or encrypted_webhook_secret ~ '^v1\.')
  )
);
create unique index comms_channel_configs_whatsapp_phone_unique
  on public.comms_channel_configs (whatsapp_phone_number_id)
  where channel = 'whatsapp' and whatsapp_phone_number_id is not null;

create table public.comms_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null check (channel in ('sms_dlt', 'whatsapp')),
  template_key text not null check (template_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null check (category in ('transactional', 'service_implicit', 'service_explicit', 'promotional', 'utility')),
  dlt_template_id text,
  sender_id text,
  whatsapp_template_name text,
  language_code text not null default 'en' check (language_code in ('en', 'hi')),
  body_template text not null check (char_length(btrim(body_template)) between 1 and 5000),
  variable_keys text[] not null default '{}',
  approval_status text not null default 'draft' check (approval_status in ('draft', 'approved', 'rejected')),
  is_active boolean not null default true,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comms_templates_tenant_id_id unique (tenant_id, id),
  constraint comms_templates_key_unique unique (tenant_id, channel, template_key),
  constraint comms_templates_channel_ids check (
    (channel = 'sms_dlt' and dlt_template_id is not null and char_length(btrim(dlt_template_id)) > 0
      and sender_id is not null and sender_id ~ '^[A-Z0-9]{6}$' and whatsapp_template_name is null)
    or (channel = 'whatsapp' and whatsapp_template_name is not null and whatsapp_template_name ~ '^[a-z][a-z0-9_]{2,63}$'
      and dlt_template_id is null and sender_id is null)
  ),
  constraint comms_templates_variable_keys check (
    array_position(variable_keys, null) is null
  )
);
create index comms_templates_tenant_channel_idx on public.comms_templates (tenant_id, channel, approval_status);

create table public.comms_guardian_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  guardian_id uuid not null,
  channel text not null check (channel in ('sms_dlt', 'whatsapp')),
  opted_in boolean not null,
  source text not null check (source in ('guardian_portal', 'school_admin', 'webhook_stop')),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint comms_guardian_consents_tenant_id_id unique (tenant_id, id),
  constraint comms_guardian_consents_guardian_channel unique (tenant_id, guardian_id, channel),
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade
);
create index comms_guardian_consents_guardian_idx on public.comms_guardian_consents (tenant_id, guardian_id);

create table public.comms_broadcasts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null check (channel in ('sms_dlt', 'whatsapp')),
  template_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  audience_type text not null check (audience_type in ('all_school', 'class_section', 'transport_route', 'custom_students')),
  audience_filter_json jsonb not null default '{}'::jsonb check (jsonb_typeof(audience_filter_json) = 'object'),
  template_params_json jsonb not null default '{}'::jsonb check (jsonb_typeof(template_params_json) = 'object'),
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'queued', 'sending', 'completed', 'cancelled', 'blocked_quiet_hours')),
  scheduled_for timestamptz,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  sent_count integer not null default 0 check (sent_count >= 0),
  delivered_count integer not null default 0 check (delivered_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  skipped_opt_out_count integer not null default 0 check (skipped_opt_out_count >= 0),
  created_by uuid,
  approved_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comms_broadcasts_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, template_id) references public.comms_templates (tenant_id, id) on delete restrict
);
create index comms_broadcasts_tenant_created_idx on public.comms_broadcasts (tenant_id, created_at desc);
create index comms_broadcasts_queue_idx on public.comms_broadcasts (status, scheduled_for) where status in ('scheduled', 'queued');

create table public.comms_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  broadcast_id uuid not null,
  guardian_id uuid not null,
  student_id uuid,
  channel text not null check (channel in ('sms_dlt', 'whatsapp')),
  recipient_hash text not null check (recipient_hash ~ '^[a-f0-9]{64}$'),
  provider_message_id text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped_opt_out', 'skipped_missing_phone')),
  failure_reason text,
  sent_at timestamptz,
  delivered_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint comms_delivery_logs_tenant_id_id unique (tenant_id, id),
  constraint comms_delivery_logs_idempotent unique (tenant_id, broadcast_id, guardian_id, channel),
  foreign key (tenant_id, broadcast_id) references public.comms_broadcasts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index comms_delivery_logs_queue_idx on public.comms_delivery_logs (tenant_id, broadcast_id, status);
create unique index comms_delivery_logs_provider_message_idx on public.comms_delivery_logs (tenant_id, provider_message_id) where provider_message_id is not null;

alter table public.comms_channel_configs enable row level security;
alter table public.comms_channel_configs force row level security;
alter table public.comms_templates enable row level security;
alter table public.comms_templates force row level security;
alter table public.comms_guardian_consents enable row level security;
alter table public.comms_guardian_consents force row level security;
alter table public.comms_broadcasts enable row level security;
alter table public.comms_broadcasts force row level security;
alter table public.comms_delivery_logs enable row level security;
alter table public.comms_delivery_logs force row level security;

revoke all on public.comms_channel_configs from public, anon, authenticated;
revoke all on public.comms_templates from public, anon, authenticated;
revoke all on public.comms_guardian_consents from public, anon, authenticated;
revoke all on public.comms_broadcasts from public, anon, authenticated;
revoke all on public.comms_delivery_logs from public, anon, authenticated;
grant select, insert, update, delete on public.comms_channel_configs, public.comms_templates, public.comms_guardian_consents, public.comms_broadcasts, public.comms_delivery_logs to service_role;
grant select on public.comms_templates, public.comms_guardian_consents, public.comms_broadcasts, public.comms_delivery_logs to authenticated;

create policy comms_templates_select_admin on public.comms_templates for select to authenticated
  using (exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = comms_templates.tenant_id and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role::text = any (array['super_admin', 'principal', 'admin_staff'])
  ));
create policy comms_guardian_consents_select_owner_or_admin on public.comms_guardian_consents for select to authenticated
  using (
    exists (select 1 from public.guardians g where g.tenant_id = comms_guardian_consents.tenant_id
      and g.id = comms_guardian_consents.guardian_id and g.user_id = (select auth.uid()))
    or exists (select 1 from public.tenant_memberships m where m.tenant_id = comms_guardian_consents.tenant_id
      and m.user_id = (select auth.uid()) and m.status = 'active'
      and m.role::text = any (array['super_admin', 'principal', 'admin_staff']))
  );
create policy comms_broadcasts_select_admin on public.comms_broadcasts for select to authenticated
  using (exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = comms_broadcasts.tenant_id and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role::text = any (array['super_admin', 'principal', 'admin_staff'])
  ));
create policy comms_delivery_logs_select_admin on public.comms_delivery_logs for select to authenticated
  using (exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = comms_delivery_logs.tenant_id and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role::text = any (array['super_admin', 'principal', 'admin_staff'])
  ));

create or replace function public.comms_config_list(p_tenant_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'channel', channel, 'provider_key', provider_key, 'dlt_entity_id', dlt_entity_id,
    'default_sender_id', default_sender_id, 'whatsapp_phone_number_id', whatsapp_phone_number_id,
    'key_last4', key_last4, 'webhook_secret_last4', webhook_secret_last4, 'is_enabled', is_enabled,
    'quiet_hours_start', to_char(quiet_hours_start, 'HH24:MI'), 'quiet_hours_end', to_char(quiet_hours_end, 'HH24:MI'),
    'updated_at', updated_at
  ) order by channel), '[]'::jsonb)
  from public.comms_channel_configs where tenant_id = p_tenant_id;
$$;

create or replace function public.comms_config_runtime(p_tenant_id uuid, p_channel text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'channel', channel, 'provider_key', provider_key, 'dlt_entity_id', dlt_entity_id,
    'default_sender_id', default_sender_id, 'whatsapp_phone_number_id', whatsapp_phone_number_id,
    'encrypted_api_key', encrypted_api_key, 'encrypted_webhook_secret', encrypted_webhook_secret,
    'is_enabled', is_enabled, 'quiet_hours_start', to_char(quiet_hours_start, 'HH24:MI'),
    'quiet_hours_end', to_char(quiet_hours_end, 'HH24:MI')
  ) from public.comms_channel_configs where tenant_id = p_tenant_id and channel = p_channel;
$$;

create or replace function public.comms_config_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_channel text := p_data->>'channel';
  v_provider text := p_data->>'provider_key';
  v_old public.comms_channel_configs%rowtype;
  v_cipher text := p_data->>'encrypted_api_key';
  v_webhook_cipher text := p_data->>'encrypted_webhook_secret';
  v_enabled boolean := coalesce((p_data->>'is_enabled')::boolean, false);
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  if v_channel not in ('sms_dlt', 'whatsapp') then raise exception 'invalid channel' using errcode = '22023'; end if;
  if (v_channel = 'sms_dlt' and v_provider not in ('msg91', 'textlocal', 'gupshup', 'mock'))
    or (v_channel = 'whatsapp' and v_provider not in ('meta_cloud', 'mock')) then
    raise exception 'provider does not match channel' using errcode = '22023';
  end if;
  select * into v_old from public.comms_channel_configs where tenant_id = p_tenant_id and channel = v_channel for update;
  if not found and v_cipher is null and v_provider <> 'mock' then raise exception 'API key is required' using errcode = '22023'; end if;
  if found and v_cipher is null and v_provider <> 'mock' and v_old.encrypted_api_key is null then raise exception 'API key is required' using errcode = '22023'; end if;
  if v_enabled and v_channel = 'sms_dlt' and (
    coalesce(p_data->>'dlt_entity_id', v_old.dlt_entity_id, '') !~ '^[0-9]{10,25}$'
    or coalesce(p_data->>'default_sender_id', v_old.default_sender_id, '') !~ '^[A-Z0-9]{6}$'
  ) then raise exception 'valid DLT entity and sender header are required before enabling SMS' using errcode = '22023'; end if;
  if v_enabled and v_channel = 'whatsapp' and coalesce(p_data->>'whatsapp_phone_number_id', v_old.whatsapp_phone_number_id, '') !~ '^[0-9]{5,24}$'
    then raise exception 'WhatsApp phone number ID is required before enabling' using errcode = '22023'; end if;
  if found then
    update public.comms_channel_configs set
      provider_key = v_provider,
      dlt_entity_id = case when p_data ? 'dlt_entity_id' then nullif(p_data->>'dlt_entity_id', '') else dlt_entity_id end,
      default_sender_id = case when p_data ? 'default_sender_id' then nullif(p_data->>'default_sender_id', '') else default_sender_id end,
      whatsapp_phone_number_id = case when p_data ? 'whatsapp_phone_number_id' then nullif(p_data->>'whatsapp_phone_number_id', '') else whatsapp_phone_number_id end,
      encrypted_api_key = coalesce(v_cipher, encrypted_api_key),
      key_last4 = case when v_cipher is null then key_last4 else coalesce(p_data->>'key_last4', '') end,
      encrypted_webhook_secret = coalesce(v_webhook_cipher, encrypted_webhook_secret),
      webhook_secret_last4 = case when v_webhook_cipher is null then webhook_secret_last4 else coalesce(p_data->>'webhook_secret_last4', '') end,
      is_enabled = v_enabled,
      quiet_hours_start = coalesce(nullif(p_data->>'quiet_hours_start', '')::time, quiet_hours_start),
      quiet_hours_end = coalesce(nullif(p_data->>'quiet_hours_end', '')::time, quiet_hours_end),
      updated_by = p_actor, updated_at = now()
    where id = v_old.id;
  else
    insert into public.comms_channel_configs (
      tenant_id, channel, provider_key, dlt_entity_id, default_sender_id, whatsapp_phone_number_id,
      encrypted_api_key, key_last4, encrypted_webhook_secret, webhook_secret_last4, is_enabled,
      quiet_hours_start, quiet_hours_end, updated_by
    ) values (
      p_tenant_id, v_channel, v_provider, nullif(p_data->>'dlt_entity_id', ''), nullif(p_data->>'default_sender_id', ''),
      nullif(p_data->>'whatsapp_phone_number_id', ''), v_cipher, coalesce(p_data->>'key_last4', ''),
      v_webhook_cipher, coalesce(p_data->>'webhook_secret_last4', ''), v_enabled,
      coalesce(nullif(p_data->>'quiet_hours_start', '')::time, '21:00'::time),
      coalesce(nullif(p_data->>'quiet_hours_end', '')::time, '09:00'::time), p_actor
    );
  end if;
  perform private.audit(p_tenant_id, 'comms.channel_config_saved', 'comms_channel_config', v_channel,
    jsonb_build_object('channel', v_channel, 'provider_key', v_provider, 'enabled', v_enabled,
      'api_key_changed', v_cipher is not null, 'webhook_secret_changed', v_webhook_cipher is not null), p_actor, v_role);
  return public.comms_config_list(p_tenant_id);
end $$;

create or replace function public.comms_templates_list(p_tenant_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'channel', channel, 'template_key', template_key, 'name', name, 'category', category,
    'dlt_template_id', dlt_template_id, 'sender_id', sender_id, 'whatsapp_template_name', whatsapp_template_name,
    'language_code', language_code, 'body_template', body_template, 'variable_keys', variable_keys,
    'approval_status', approval_status, 'is_active', is_active, 'updated_at', updated_at
  ) order by updated_at desc), '[]'::jsonb)
  from public.comms_templates where tenant_id = p_tenant_id;
$$;

create or replace function public.comms_template_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_id uuid := nullif(p_data->>'id', '')::uuid;
  v_channel text := p_data->>'channel';
  v_key text := p_data->>'template_key';
  v_status text := coalesce(p_data->>'approval_status', 'draft');
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  if v_channel not in ('sms_dlt', 'whatsapp') or v_status not in ('draft', 'approved', 'rejected') then
    raise exception 'invalid template channel or approval status' using errcode = '22023';
  end if;
  if v_channel = 'sms_dlt' and (nullif(p_data->>'dlt_template_id', '') is null or (p_data->>'sender_id') !~ '^[A-Z0-9]{6}$') then
    raise exception 'DLT template ID and approved sender header are required' using errcode = '22023';
  end if;
  if v_channel = 'whatsapp' and (p_data->>'whatsapp_template_name') !~ '^[a-z][a-z0-9_]{2,63}$' then
    raise exception 'valid WhatsApp template name is required' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.comms_templates (
      tenant_id, channel, template_key, name, category, dlt_template_id, sender_id, whatsapp_template_name,
      language_code, body_template, variable_keys, approval_status, is_active, created_by, updated_by
    ) values (
      p_tenant_id, v_channel, v_key, p_data->>'name', p_data->>'category',
      nullif(p_data->>'dlt_template_id', ''), nullif(p_data->>'sender_id', ''),
      nullif(p_data->>'whatsapp_template_name', ''), coalesce(p_data->>'language_code', 'en'),
      p_data->>'body_template', array(select jsonb_array_elements_text(coalesce(p_data->'variable_keys', '[]'::jsonb))),
      v_status, coalesce((p_data->>'is_active')::boolean, true), p_actor, p_actor
    ) returning id into v_id;
  else
    update public.comms_templates set
      name = coalesce(p_data->>'name', name),
      category = coalesce(p_data->>'category', category),
      dlt_template_id = case when p_data ? 'dlt_template_id' then nullif(p_data->>'dlt_template_id', '') else dlt_template_id end,
      sender_id = case when p_data ? 'sender_id' then nullif(p_data->>'sender_id', '') else sender_id end,
      whatsapp_template_name = case when p_data ? 'whatsapp_template_name' then nullif(p_data->>'whatsapp_template_name', '') else whatsapp_template_name end,
      language_code = coalesce(p_data->>'language_code', language_code),
      body_template = coalesce(p_data->>'body_template', body_template),
      variable_keys = case when p_data ? 'variable_keys' then array(select jsonb_array_elements_text(p_data->'variable_keys')) else variable_keys end,
      approval_status = v_status,
      is_active = coalesce((p_data->>'is_active')::boolean, is_active),
      updated_by = p_actor, updated_at = now()
    where tenant_id = p_tenant_id and id = v_id;
    if not found then raise exception 'template not found' using errcode = 'P0404'; end if;
  end if;
  perform private.audit(p_tenant_id, 'comms.template_saved', 'comms_template', v_id::text,
    jsonb_build_object('channel', v_channel, 'template_key', v_key, 'approval_status', v_status), p_actor, v_role);
  return public.comms_templates_list(p_tenant_id);
end $$;

create or replace function public.comms_guardian_consent_list(p_tenant_id uuid, p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_guardian_id uuid;
begin
  select g.id into v_guardian_id from public.guardians g
  where g.tenant_id = p_tenant_id and g.user_id = p_actor;
  if v_guardian_id is null then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('channel', c.channel, 'opted_in', c.opted_in, 'source', c.source, 'updated_at', c.updated_at) order by c.channel)
    from public.comms_guardian_consents c where c.tenant_id = p_tenant_id and c.guardian_id = v_guardian_id), '[]'::jsonb);
end $$;

create or replace function public.comms_guardian_consent_upsert(p_tenant_id uuid, p_actor uuid, p_guardian_id uuid, p_channel text, p_opted_in boolean, p_source text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_role text; v_source text := p_source;
begin
  if p_channel not in ('sms_dlt', 'whatsapp') then raise exception 'invalid channel' using errcode = '22023'; end if;
  if p_source = 'guardian_portal' then
    if not exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_guardian_id and g.user_id = p_actor) then
      raise exception 'guardian not found' using errcode = 'P0404';
    end if;
    v_role := 'parent';
  elsif p_source = 'webhook_stop' then
    v_role := private.fin_require_role(p_tenant_id, null, array['system']);
  else
    v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
    v_source := 'school_admin';
    if not exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_guardian_id) then
      raise exception 'guardian not found' using errcode = 'P0404';
    end if;
  end if;
  insert into public.comms_guardian_consents (tenant_id, guardian_id, channel, opted_in, source, updated_by)
  values (p_tenant_id, p_guardian_id, p_channel, p_opted_in, v_source, p_actor)
  on conflict (tenant_id, guardian_id, channel) do update
    set opted_in = excluded.opted_in, source = excluded.source, updated_at = now(), updated_by = excluded.updated_by;
  perform private.audit(p_tenant_id, 'comms.guardian_consent_updated', 'comms_guardian_consent', p_guardian_id::text,
    jsonb_build_object('channel', p_channel, 'opted_in', p_opted_in, 'source', v_source), p_actor, v_role);
  return jsonb_build_object('guardian_id', p_guardian_id, 'channel', p_channel, 'opted_in', p_opted_in, 'source', v_source);
end $$;

create or replace function public.comms_audiences(p_tenant_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(aud order by (aud->>'id')), '[]'::jsonb) from (
    select jsonb_build_object('id', 'all_school', 'label', 'All School', 'total_count', count(distinct s.id),
      'eligible_count', count(distinct s.id), 'excluded_count', 0, 'consent_state', 'passed') as aud
    from public.students s where s.tenant_id = p_tenant_id and s.status = 'active'
    union all
    select jsonb_build_object('id', 'class_section:' || s.class_label || ':' || coalesce(s.section, ''),
      'label', s.class_label || coalesce(' · ' || s.section, ''), 'total_count', count(distinct s.id),
      'eligible_count', count(distinct s.id), 'excluded_count', 0, 'consent_state', 'passed')
    from public.students s where s.tenant_id = p_tenant_id and s.status = 'active'
    group by s.class_label, s.section
    union all
    select jsonb_build_object('id', 'transport_route:' || r.id::text, 'label', r.name,
      'total_count', count(distinct a.student_id), 'eligible_count', count(distinct a.student_id),
      'excluded_count', 0, 'consent_state', 'passed')
    from public.transport_routes r left join public.student_transport_assignments a
      on a.tenant_id = r.tenant_id and a.route_id = r.id and a.status = 'active'
    where r.tenant_id = p_tenant_id and r.status = 'active'
    group by r.id, r.name
  ) q;
$$;

create or replace function public.comms_broadcast_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_role text; v_id uuid;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  if not exists (select 1 from public.comms_templates t where t.tenant_id = p_tenant_id and t.id = (p_data->>'template_id')::uuid
      and t.channel = p_data->>'channel' and t.is_active and t.approval_status = 'approved') then
    raise exception 'approved template not found for channel' using errcode = 'P0404';
  end if;
  insert into public.comms_broadcasts (
    tenant_id, channel, template_id, title, audience_type, audience_filter_json, template_params_json,
    priority, status, scheduled_for, created_by, approved_by
  ) values (
    p_tenant_id, p_data->>'channel', (p_data->>'template_id')::uuid, p_data->>'title',
    p_data->>'audience_type', coalesce(p_data->'audience_filter_json', '{}'::jsonb),
    coalesce(p_data->'template_params_json', '{}'::jsonb), coalesce(p_data->>'priority', 'normal'),
    'draft', nullif(p_data->>'scheduled_for', '')::timestamptz, p_actor,
    case when coalesce(p_data->>'priority', 'normal') = 'urgent' then p_actor else null end
  ) returning id into v_id;
  perform private.audit(p_tenant_id, 'comms.broadcast_created', 'comms_broadcast', v_id::text,
    jsonb_build_object('channel', p_data->>'channel', 'audience_type', p_data->>'audience_type',
      'priority', coalesce(p_data->>'priority', 'normal')), p_actor, v_role);
  return jsonb_build_object('id', v_id, 'status', 'draft');
end $$;

create or replace function public.comms_broadcast_list(p_tenant_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'title', b.title, 'channel', b.channel, 'template_name', t.name,
    'audience_label', b.audience_type, 'recipient_count', b.recipient_count, 'scheduled_at', b.scheduled_for,
    'dispatched_at', (select max(d.sent_at) from public.comms_delivery_logs d where d.tenant_id = b.tenant_id and d.broadcast_id = b.id),
    'created_at', b.created_at, 'status', b.status, 'provider_reference', null,
    'status_detail', case when b.status = 'blocked_quiet_hours' then 'Blocked during IST quiet hours' else null end
  ) order by b.created_at desc), '[]'::jsonb)
  from public.comms_broadcasts b join public.comms_templates t on t.tenant_id = b.tenant_id and t.id = b.template_id
  where b.tenant_id = p_tenant_id;
$$;

create or replace function public.comms_resolve_broadcast_recipients(p_tenant_id uuid, p_audience_type text, p_filter jsonb, p_channel text)
returns table (guardian_id uuid, student_id uuid, phone text, opted_in boolean)
language sql stable security definer set search_path = ''
as $$
  select distinct on (g.id) g.id, s.id, g.phone,
    coalesce(c.opted_in, false)
  from public.students s
  join public.student_guardians sg on sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.receives_alerts
  join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
  left join public.comms_guardian_consents c on c.tenant_id = g.tenant_id and c.guardian_id = g.id and c.channel = p_channel
  left join public.student_transport_assignments a on a.tenant_id = s.tenant_id and a.student_id = s.id and a.status = 'active'
  where s.tenant_id = p_tenant_id and s.status = 'active'
    and case p_audience_type
      when 'all_school' then true
      when 'class_section' then s.class_label = p_filter->>'class_label'
        and coalesce(s.section, '') = coalesce(p_filter->>'section', '')
      when 'transport_route' then a.route_id = nullif(p_filter->>'route_id', '')::uuid
      when 'custom_students' then s.id = any (array(select jsonb_array_elements_text(coalesce(p_filter->'student_ids', '[]'::jsonb))::uuid))
      else false
    end
  order by g.id, s.id;
$$;

create or replace function public.comms_broadcast_preview(p_tenant_id uuid, p_actor uuid, p_broadcast_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  b public.comms_broadcasts%rowtype;
  v_total integer;
  v_missing integer;
  v_opted integer;
  v_eligible integer;
  v_start time;
  v_end time;
  v_now time;
  v_quiet boolean;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  select * into b from public.comms_broadcasts where tenant_id = p_tenant_id and id = p_broadcast_id;
  if not found then raise exception 'broadcast not found' using errcode = 'P0404'; end if;
  select
    count(*),
    count(*) filter (where phone is null),
    count(*) filter (where phone is not null and not opted_in),
    count(*) filter (where phone is not null and (b.priority = 'urgent' or opted_in))
    into v_total, v_missing, v_opted, v_eligible
    from public.comms_resolve_broadcast_recipients(p_tenant_id, b.audience_type, b.audience_filter_json, b.channel);
  select quiet_hours_start, quiet_hours_end into v_start, v_end from public.comms_channel_configs where tenant_id = p_tenant_id and channel = b.channel;
  v_start := coalesce(v_start, '21:00'::time); v_end := coalesce(v_end, '09:00'::time);
  v_now := (p_now at time zone 'Asia/Kolkata')::time;
  v_quiet := case
    when v_start > v_end then (v_now >= v_start or v_now < v_end)
    else (v_now >= v_start and v_now < v_end)
  end;
  return jsonb_build_object(
    'recipient_count', v_total,
    'eligible_count', v_eligible,
    'excluded_opt_out_count', case when b.priority = 'urgent' then 0 else v_opted end,
    'missing_phone_count', v_missing,
    'quiet_hours_active', v_quiet
  );
end $$;

create or replace function public.comms_broadcast_candidates(p_tenant_id uuid, p_actor uuid, p_broadcast_id uuid)
returns table (guardian_id uuid, student_id uuid, phone text, opted_in boolean, channel text, template_name text, language_code text, body_template text, variable_keys text[], template_params_json jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare b public.comms_broadcasts%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  select * into b from public.comms_broadcasts where tenant_id = p_tenant_id and id = p_broadcast_id;
  if not found then raise exception 'broadcast not found' using errcode = 'P0404'; end if;
  return query
    select r.guardian_id, r.student_id, r.phone, r.opted_in, b.channel,
      coalesce(t.whatsapp_template_name, t.dlt_template_id), t.language_code, t.body_template, t.variable_keys, b.template_params_json
    from public.comms_resolve_broadcast_recipients(p_tenant_id, b.audience_type, b.audience_filter_json, b.channel) r
    join public.comms_templates t on t.tenant_id = b.tenant_id and t.id = b.template_id;
end $$;

create or replace function public.comms_broadcast_queue(p_tenant_id uuid, p_actor uuid, p_broadcast_id uuid, p_hashes jsonb, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_role text; b public.comms_broadcasts%rowtype; t public.comms_templates%rowtype; c public.comms_channel_configs%rowtype;
  v_start time; v_end time; v_now time; v_quiet boolean; v_total integer; v_inserted integer;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  select * into b from public.comms_broadcasts where tenant_id = p_tenant_id and id = p_broadcast_id for update;
  if not found then raise exception 'broadcast not found' using errcode = 'P0404'; end if;
  if b.status in ('sending', 'completed', 'cancelled') then
    return jsonb_build_object(
      'id', b.id, 'status', b.status,
      'recipient_count', b.recipient_count, 'queued_count', 0,
      'skipped_opt_out_count', b.skipped_opt_out_count
    );
  end if;
  select * into t from public.comms_templates where tenant_id = p_tenant_id and id = b.template_id and is_active and approval_status = 'approved';
  if not found then raise exception 'approved template is required' using errcode = 'P0404'; end if;
  select * into c from public.comms_channel_configs where tenant_id = p_tenant_id and channel = b.channel and is_enabled;
  if not found then raise exception 'channel is not configured' using errcode = 'P0430'; end if;
  if b.channel = 'sms_dlt' and (c.dlt_entity_id !~ '^[0-9]{10,25}$' or c.default_sender_id !~ '^[A-Z0-9]{6}$' or t.dlt_template_id is null) then
    raise exception 'DLT entity, sender and template approval are required' using errcode = 'P0430';
  end if;
  if b.channel = 'whatsapp' then perform private.require_plugin(p_tenant_id, 'whatsapp_hub'); end if;
  v_start := c.quiet_hours_start; v_end := c.quiet_hours_end;
  v_now := (p_now at time zone 'Asia/Kolkata')::time;
  v_quiet := case
    when v_start > v_end then (v_now >= v_start or v_now < v_end)
    else (v_now >= v_start and v_now < v_end)
  end;
  if b.priority = 'normal' and v_quiet then
    update public.comms_broadcasts set status = 'blocked_quiet_hours', updated_at = now() where id = b.id;
    perform private.audit(p_tenant_id, 'comms.broadcast_blocked_quiet_hours', 'comms_broadcast', b.id::text,
      jsonb_build_object('channel', b.channel, 'priority', b.priority), p_actor, v_role);
    return jsonb_build_object('id', b.id, 'status', 'blocked_quiet_hours', 'recipient_count', 0);
  end if;
  if b.scheduled_for is not null and b.scheduled_for > p_now then
    update public.comms_broadcasts set status = 'scheduled', updated_at = now() where id = b.id;
    return jsonb_build_object('id', b.id, 'status', 'scheduled', 'recipient_count', 0);
  end if;
  with recipients as (
    select r.*, h.recipient_hash
    from public.comms_resolve_broadcast_recipients(p_tenant_id, b.audience_type, b.audience_filter_json, b.channel) r
    left join jsonb_to_recordset(coalesce(p_hashes, '[]'::jsonb)) as h(guardian_id uuid, student_id uuid, recipient_hash text)
      on h.guardian_id = r.guardian_id and h.student_id = r.student_id
  ), ins as (
    insert into public.comms_delivery_logs (tenant_id, broadcast_id, guardian_id, student_id, channel, recipient_hash, status)
    select p_tenant_id, b.id, r.guardian_id, r.student_id, b.channel, r.recipient_hash,
      case when r.phone is null then 'skipped_missing_phone'
        when b.priority = 'normal' and not r.opted_in then 'skipped_opt_out' else 'queued' end
    from recipients r
    where r.recipient_hash is not null
    on conflict (tenant_id, broadcast_id, guardian_id, channel) do nothing
    returning status
  )
  select count(*), count(*) filter (where status = 'queued') into v_total, v_inserted from ins;
  if exists (select 1 from public.comms_resolve_broadcast_recipients(p_tenant_id, b.audience_type, b.audience_filter_json, b.channel) r
      left join jsonb_to_recordset(coalesce(p_hashes, '[]'::jsonb)) as h(guardian_id uuid, student_id uuid, recipient_hash text)
        on h.guardian_id = r.guardian_id and h.student_id = r.student_id where h.recipient_hash is null) then
    raise exception 'recipient hash mapping incomplete' using errcode = '22023';
  end if;
  update public.comms_broadcasts set
    status = case when exists (select 1 from public.comms_delivery_logs d where d.tenant_id = p_tenant_id and d.broadcast_id = b.id and d.status = 'queued') then 'queued' else 'completed' end,
    recipient_count = (select count(*) from public.comms_delivery_logs d where d.tenant_id = p_tenant_id and d.broadcast_id = b.id),
    skipped_opt_out_count = (select count(*) from public.comms_delivery_logs d where d.tenant_id = p_tenant_id and d.broadcast_id = b.id and d.status = 'skipped_opt_out'),
    updated_at = now()
  where id = b.id;
  perform private.audit(p_tenant_id, 'comms.broadcast_queued', 'comms_broadcast', b.id::text,
    jsonb_build_object('channel', b.channel, 'priority', b.priority, 'candidate_count', v_total, 'queued_count', v_inserted), p_actor, v_role);
  return jsonb_build_object('id', b.id, 'status', (select status from public.comms_broadcasts where id = b.id),
    'recipient_count', (select recipient_count from public.comms_broadcasts where id = b.id),
    'queued_count', (select count(*) from public.comms_delivery_logs where tenant_id = p_tenant_id and broadcast_id = b.id and status = 'queued'),
    'skipped_opt_out_count', (select skipped_opt_out_count from public.comms_broadcasts where id = b.id));
end $$;

create or replace function public.comms_delivery_dispatch_items(p_tenant_id uuid, p_actor uuid, p_broadcast_id uuid)
returns table (delivery_id uuid, guardian_id uuid, student_id uuid, recipient_phone text, channel text,
  template_name text, language_code text, body_template text, variable_keys text[], template_params_json jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  return query
    select d.id, d.guardian_id, d.student_id, g.phone, d.channel, coalesce(t.whatsapp_template_name, t.dlt_template_id),
      t.language_code, t.body_template, t.variable_keys, b.template_params_json
    from public.comms_delivery_logs d
    join public.comms_broadcasts b on b.tenant_id = d.tenant_id and b.id = d.broadcast_id
    join public.comms_templates t on t.tenant_id = b.tenant_id and t.id = b.template_id
    join public.guardians g on g.tenant_id = d.tenant_id and g.id = d.guardian_id
    where d.tenant_id = p_tenant_id and d.broadcast_id = p_broadcast_id and d.status = 'queued'
    order by d.id;
end $$;

create or replace function public.comms_delivery_update(p_tenant_id uuid, p_actor uuid, p_delivery_id uuid, p_status text, p_provider_message_id text default null, p_failure_reason text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_role text; d public.comms_delivery_logs%rowtype; v_changed boolean := false;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'system']);
  if p_status not in ('sent', 'delivered', 'read', 'failed') then raise exception 'invalid delivery status' using errcode = '22023'; end if;
  select * into d from public.comms_delivery_logs where tenant_id = p_tenant_id and id = p_delivery_id for update;
  if not found then raise exception 'delivery not found' using errcode = 'P0404'; end if;
  if d.status = p_status then return false; end if;
  if d.status in ('skipped_opt_out', 'skipped_missing_phone', 'failed', 'read') then return false; end if;
  if d.status = 'delivered' and p_status in ('sent', 'failed') then return false; end if;
  if p_status = 'failed' and d.status not in ('queued', 'sent') then return false; end if;
  update public.comms_delivery_logs set status = p_status,
    provider_message_id = coalesce(p_provider_message_id, provider_message_id),
    failure_reason = case when p_status = 'failed' then left(coalesce(p_failure_reason, 'provider_error'), 160) else null end,
    sent_at = case when p_status in ('sent', 'delivered', 'read') then coalesce(sent_at, now()) else sent_at end,
    delivered_at = case when p_status in ('delivered', 'read') then coalesce(delivered_at, now()) else delivered_at end,
    updated_at = now()
  where id = d.id;
  v_changed := true;
  update public.comms_broadcasts b set
    sent_count = (select count(*) from public.comms_delivery_logs x where x.tenant_id = b.tenant_id and x.broadcast_id = b.id and x.status in ('sent', 'delivered', 'read')),
    delivered_count = (select count(*) from public.comms_delivery_logs x where x.tenant_id = b.tenant_id and x.broadcast_id = b.id and x.status in ('delivered', 'read')),
    failed_count = (select count(*) from public.comms_delivery_logs x where x.tenant_id = b.tenant_id and x.broadcast_id = b.id and x.status = 'failed'),
    status = case when not exists (select 1 from public.comms_delivery_logs x where x.tenant_id = b.tenant_id and x.broadcast_id = b.id and x.status = 'queued') then 'completed' else 'sending' end,
    updated_at = now()
  where b.tenant_id = p_tenant_id and b.id = d.broadcast_id;
  return v_changed;
end $$;

create or replace function public.comms_webhook_delivery_update(p_tenant_id uuid, p_provider_message_id text, p_status text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from public.comms_delivery_logs where tenant_id = p_tenant_id and provider_message_id = p_provider_message_id;
  if v_id is null then return false; end if;
  return public.comms_delivery_update(p_tenant_id, null, v_id, p_status, p_provider_message_id, null);
end $$;

create or replace function public.comms_stop_opt_out(p_tenant_id uuid, p_channel text, p_recipient_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian uuid;
  v_found boolean := false;
begin
  for v_guardian in
    select distinct guardian_id from public.comms_delivery_logs
    where tenant_id = p_tenant_id and channel = p_channel and recipient_hash = p_recipient_hash
  loop
    perform public.comms_guardian_consent_upsert(p_tenant_id, null, v_guardian, p_channel, false, 'webhook_stop');
    v_found := true;
  end loop;
  return v_found;
end $$;

create or replace function public.comms_stop_opt_out_phone(p_tenant_id uuid, p_channel text, p_phone text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian uuid;
  v_found boolean := false;
begin
  for v_guardian in
    select id from public.guardians
    where tenant_id = p_tenant_id and phone = p_phone
  loop
    perform public.comms_guardian_consent_upsert(p_tenant_id, null, v_guardian, p_channel, false, 'webhook_stop');
    v_found := true;
  end loop;
  return v_found;
end $$;

create or replace function public.comms_tenant_for_whatsapp_phone(p_phone_number_id text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select tenant_id from public.comms_channel_configs
  where channel = 'whatsapp' and whatsapp_phone_number_id = p_phone_number_id and is_enabled
  limit 1;
$$;

create or replace function public.comms_parent_preferences(p_tenant_id uuid, p_actor uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select public.comms_guardian_consent_list(p_tenant_id, p_actor); $$;

create or replace function public.comms_parent_preference_update(p_tenant_id uuid, p_actor uuid, p_channel text, p_opted_in boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_guardian uuid;
begin
  select g.id into v_guardian from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor;
  if v_guardian is null then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  return public.comms_guardian_consent_upsert(p_tenant_id, p_actor, v_guardian, p_channel, p_opted_in, 'guardian_portal');
end $$;

revoke all on function public.comms_config_list(uuid) from public, anon, authenticated;
revoke all on function public.comms_config_runtime(uuid, text) from public, anon, authenticated;
revoke all on function public.comms_config_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.comms_templates_list(uuid) from public, anon, authenticated;
revoke all on function public.comms_template_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.comms_guardian_consent_list(uuid, uuid) from public, anon, authenticated;
revoke all on function public.comms_guardian_consent_upsert(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated;
revoke all on function public.comms_audiences(uuid) from public, anon, authenticated;
revoke all on function public.comms_broadcast_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.comms_broadcast_list(uuid) from public, anon, authenticated;
revoke all on function public.comms_resolve_broadcast_recipients(uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.comms_broadcast_preview(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.comms_broadcast_candidates(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.comms_broadcast_queue(uuid, uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.comms_delivery_dispatch_items(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.comms_delivery_update(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.comms_webhook_delivery_update(uuid, text, text) from public, anon, authenticated;
revoke all on function public.comms_stop_opt_out(uuid, text, text) from public, anon, authenticated;
revoke all on function public.comms_stop_opt_out_phone(uuid, text, text) from public, anon, authenticated;
revoke all on function public.comms_tenant_for_whatsapp_phone(text) from public, anon, authenticated;
revoke all on function public.comms_parent_preferences(uuid, uuid) from public, anon, authenticated;
revoke all on function public.comms_parent_preference_update(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.comms_config_list(uuid) to service_role;
grant execute on function public.comms_config_runtime(uuid, text) to service_role;
grant execute on function public.comms_config_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.comms_templates_list(uuid) to service_role;
grant execute on function public.comms_template_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.comms_guardian_consent_list(uuid, uuid) to service_role;
grant execute on function public.comms_guardian_consent_upsert(uuid, uuid, uuid, text, boolean, text) to service_role;
grant execute on function public.comms_audiences(uuid) to service_role;
grant execute on function public.comms_broadcast_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.comms_broadcast_list(uuid) to service_role;
grant execute on function public.comms_resolve_broadcast_recipients(uuid, text, jsonb, text) to service_role;
grant execute on function public.comms_broadcast_preview(uuid, uuid, uuid, timestamptz) to service_role;
grant execute on function public.comms_broadcast_candidates(uuid, uuid, uuid) to service_role;
grant execute on function public.comms_broadcast_queue(uuid, uuid, uuid, jsonb, timestamptz) to service_role;
grant execute on function public.comms_delivery_dispatch_items(uuid, uuid, uuid) to service_role;
grant execute on function public.comms_delivery_update(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.comms_webhook_delivery_update(uuid, text, text) to service_role;
grant execute on function public.comms_stop_opt_out(uuid, text, text) to service_role;
grant execute on function public.comms_stop_opt_out_phone(uuid, text, text) to service_role;
grant execute on function public.comms_tenant_for_whatsapp_phone(text) to service_role;
grant execute on function public.comms_parent_preferences(uuid, uuid) to service_role;
grant execute on function public.comms_parent_preference_update(uuid, uuid, text, boolean) to service_role;