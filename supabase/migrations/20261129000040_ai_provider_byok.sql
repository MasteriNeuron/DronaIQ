-- DronaIQ AI Gateway / 040 — school-owned AI provider keys (BYOK).
--
-- Additive only. One table, ai_provider_configs, holds each school's own provider settings.
-- Invariants:
--  * The API key is stored only as AES-256-GCM ciphertext produced by the server. The database never sees the plaintext or the
--    encryption key, and no client role can read the table at all (not even the ciphertext): authenticated has no privileges.
--  * Every write is a SECURITY DEFINER RPC (search_path pinned) executable by service_role only; principals only (checked in the RPC).
--  * Using an outside provider needs an explicit, recorded consent from the principal. Without it the provider is stored but never used.
-- SQLSTATEs: P0404 not found, 42501 not allowed, 22023 invalid.

create table public.ai_provider_configs (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  provider_key      text not null check (provider_key in ('deepseek', 'openai', 'anthropic', 'google_gemini', 'openai_compatible')),
  label             text not null check (char_length(label) between 1 and 80),
  model             text not null check (char_length(model) between 1 and 120),
  base_url          text check (base_url is null or (char_length(base_url) <= 300 and base_url ~ '^https://')),
  key_ciphertext    text not null,
  key_last4         text not null check (char_length(key_last4) <= 4),
  enabled           boolean not null default false,
  external_consent  boolean not null default false,
  consent_by        uuid,
  consent_at        timestamptz,
  last_test_at      timestamptz,
  last_test_ok      boolean,
  updated_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint ai_provider_configs_one_per_provider unique (tenant_id, provider_key),
  constraint ai_provider_configs_consent_pair check (not enabled or external_consent)
);

alter table public.ai_provider_configs enable row level security;
alter table public.ai_provider_configs force  row level security;
revoke all on public.ai_provider_configs from public, anon, authenticated;
grant select, insert, update, delete on public.ai_provider_configs to service_role;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
-- The safe view: never includes the ciphertext.
create function public.ai_provider_list(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'provider_key', provider_key, 'label', label, 'model', model, 'base_url', base_url, 'key_last4', key_last4,
           'enabled', enabled, 'external_consent', external_consent, 'consent_at', consent_at, 'last_test_at', last_test_at, 'last_test_ok', last_test_ok, 'updated_at', updated_at)
         order by provider_key), '[]'::jsonb)
    from public.ai_provider_configs where tenant_id = p_tenant_id;
$$;

-- The runtime view: enabled and consented rows only, with ciphertext. Server-side use only; the route layer never returns it.
create function public.ai_provider_runtime(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('provider_key', provider_key, 'model', model, 'base_url', base_url, 'key_ciphertext', key_ciphertext) order by provider_key), '[]'::jsonb)
    from public.ai_provider_configs where tenant_id = p_tenant_id and enabled and external_consent;
$$;

create function public.ai_provider_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_key text := p_data->>'provider_key'; v_consent boolean := coalesce((p_data->>'external_consent')::boolean, false); v_enabled boolean := coalesce((p_data->>'enabled')::boolean, false);
        v_old public.ai_provider_configs%rowtype; v_exists boolean;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into v_old from public.ai_provider_configs where tenant_id = p_tenant_id and provider_key = v_key;
  v_exists := found;
  if not v_exists and (p_data->>'key_ciphertext') is null then raise exception 'an API key is required' using errcode = '22023'; end if;
  if v_enabled and not (v_consent or coalesce(v_old.external_consent, false)) then raise exception 'consent to send school text to this provider is required' using errcode = '22023'; end if;
  if not v_exists then
    insert into public.ai_provider_configs (tenant_id, provider_key, label, model, base_url, key_ciphertext, key_last4, enabled, external_consent, consent_by, consent_at, updated_by)
    values (p_tenant_id, v_key, p_data->>'label', p_data->>'model', nullif(p_data->>'base_url', ''), p_data->>'key_ciphertext', coalesce(p_data->>'key_last4', ''), v_enabled, v_consent,
            case when v_consent then p_actor end, case when v_consent then now() end, p_actor);
  else
    update public.ai_provider_configs set
      label = coalesce(p_data->>'label', label),
      model = coalesce(p_data->>'model', model),
      base_url = case when p_data ? 'base_url' then nullif(p_data->>'base_url', '') else base_url end,
      key_ciphertext = coalesce(p_data->>'key_ciphertext', key_ciphertext),
      key_last4 = case when p_data ? 'key_ciphertext' then coalesce(p_data->>'key_last4', '') else key_last4 end,
      enabled = v_enabled,
      external_consent = v_consent or external_consent,
      consent_by = case when v_consent and not external_consent then p_actor else consent_by end,
      consent_at = case when v_consent and not external_consent then now() else consent_at end,
      updated_by = p_actor, updated_at = now()
     where id = v_old.id;
  end if;
  -- the audit record names the provider and model; it never carries the key or its ciphertext
  perform private.audit(p_tenant_id, 'ai.provider_saved', 'ai_provider_config', v_key, jsonb_build_object('provider_key', v_key, 'model', p_data->>'model', 'enabled', v_enabled, 'key_changed', p_data ? 'key_ciphertext'), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.ai_provider_list(p_tenant_id);
end $$;

create function public.ai_provider_set_enabled(p_tenant_id uuid, p_actor uuid, p_provider_key text, p_enabled boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.ai_provider_configs%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into v from public.ai_provider_configs where tenant_id = p_tenant_id and provider_key = p_provider_key for update;
  if not found then raise exception 'provider not found' using errcode = 'P0404'; end if;
  if p_enabled and not v.external_consent then raise exception 'consent to send school text to this provider is required' using errcode = '22023'; end if;
  update public.ai_provider_configs set enabled = p_enabled, updated_by = p_actor, updated_at = now() where id = v.id;
  perform private.audit(p_tenant_id, case when p_enabled then 'ai.provider_enabled' else 'ai.provider_disabled' end, 'ai_provider_config', p_provider_key, jsonb_build_object('provider_key', p_provider_key), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.ai_provider_list(p_tenant_id);
end $$;

create function public.ai_provider_delete(p_tenant_id uuid, p_actor uuid, p_provider_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  delete from public.ai_provider_configs where tenant_id = p_tenant_id and provider_key = p_provider_key;
  if not found then raise exception 'provider not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'ai.provider_removed', 'ai_provider_config', p_provider_key, jsonb_build_object('provider_key', p_provider_key), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.ai_provider_list(p_tenant_id);
end $$;

create function public.ai_provider_record_test(p_tenant_id uuid, p_actor uuid, p_provider_key text, p_ok boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  update public.ai_provider_configs set last_test_at = now(), last_test_ok = p_ok where tenant_id = p_tenant_id and provider_key = p_provider_key;
  if not found then raise exception 'provider not found' using errcode = 'P0404'; end if;
  return public.ai_provider_list(p_tenant_id);
end $$;

revoke all on function public.ai_provider_list(uuid) from public, anon, authenticated;
revoke all on function public.ai_provider_runtime(uuid) from public, anon, authenticated;
revoke all on function public.ai_provider_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ai_provider_set_enabled(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.ai_provider_delete(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.ai_provider_record_test(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.ai_provider_list(uuid) to service_role;
grant execute on function public.ai_provider_runtime(uuid) to service_role;
grant execute on function public.ai_provider_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.ai_provider_set_enabled(uuid, uuid, text, boolean) to service_role;
grant execute on function public.ai_provider_delete(uuid, uuid, text) to service_role;
grant execute on function public.ai_provider_record_test(uuid, uuid, text, boolean) to service_role;
