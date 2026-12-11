-- 050: Aira, the school assistant, becomes part of the plans and an ordinary priced add-on.
--
-- Migration 048 made Aira a service that only the super admin could switch on, and kept it out of every plan.
-- The owner has since decided (11 Dec 2026):
--   * Scholar Pro and Enterprise include Aira (lib/plans/catalog.ts);
--   * other plans buy it as an add-on: on the website only, or on the website and portals;
--   * once a school has bought it, any DronaIQ platform admin switches it on; no super admin step.
-- The tenant_entitlements row records how Aira was granted (config.granted_by = 'plan' or 'addon') and its scope
-- (config.scope = 'website' or 'complete'), so a plan change never removes an Aira add-on the school bought itself.

create or replace function public.hq_set_plugin(p_actor uuid, p_tenant_id uuid, p_plugin text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plugin = 'website_core' or not exists (select 1 from public.plugin_catalog where key = p_plugin) then
    raise exception 'not a toggleable paid plugin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, config)
  values (p_tenant_id, p_plugin, p_enabled, 'pro', case when p_plugin = 'aira_assistant' then jsonb_build_object('granted_by', 'addon', 'scope', 'complete') else '{}'::jsonb end)
  on conflict (tenant_id, plugin_key) do update set enabled = excluded.enabled,
    config = case when p_plugin = 'aira_assistant' then public.tenant_entitlements.config || jsonb_build_object('granted_by', 'addon') else public.tenant_entitlements.config end,
    valid_until = case when excluded.enabled then null else public.tenant_entitlements.valid_until end;
  perform private.audit(p_tenant_id, 'hq.plugin_set', 'plugin', p_plugin, jsonb_build_object('enabled', p_enabled), p_actor, 'platform_admin');
end $$;

-- Aira bought as an add-on, with its scope: 'website', 'complete' (website and portals) or 'off'.
create or replace function public.hq_set_aira(p_actor uuid, p_tenant_id uuid, p_scope text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_scope is null or p_scope not in ('website', 'complete', 'off') then raise exception 'unknown scope' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, config, valid_until)
  values (p_tenant_id, 'aira_assistant', p_scope <> 'off', 'pro',
          jsonb_build_object('granted_by', 'addon', 'scope', case when p_scope = 'off' then 'complete' else p_scope end), null)
  on conflict (tenant_id, plugin_key) do update set enabled = excluded.enabled, valid_until = null,
    config = public.tenant_entitlements.config || jsonb_build_object('granted_by', 'addon')
             || case when p_scope = 'off' then '{}'::jsonb else jsonb_build_object('scope', p_scope) end;
  perform private.audit(p_tenant_id, 'hq.aira_set', 'plugin', 'aira_assistant', jsonb_build_object('scope', p_scope), p_actor, 'platform_admin');
end $$;

-- Plans may now contain Aira. A plan that contains it switches it on (website and portals); a plan that does not
-- switches it off only when a plan had switched it on, never when the school bought it as an add-on.
create or replace function public.hq_apply_plan(p_actor uuid, p_tenant_id uuid, p_plan text, p_plugins text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare bad text;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plan is null or p_plan not in ('website', 'foundation', 'growth', 'scholar_pro', 'enterprise') then raise exception 'unknown plan' using errcode = '22023'; end if;
  if p_plugins is null or cardinality(p_plugins) = 0 then raise exception 'a plan needs add-ons' using errcode = '22023'; end if;
  select x into bad from unnest(p_plugins) as x where not exists (select 1 from public.plugin_catalog c where c.key = x) limit 1;
  if bad is not null then raise exception 'unknown add-on %', bad using errcode = '22023'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;

  update public.tenants set plan = p_plan where id = p_tenant_id;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, valid_until, config)
  select p_tenant_id, x, true, 'pro', null, case when x = 'aira_assistant' then jsonb_build_object('granted_by', 'plan', 'scope', 'complete') else '{}'::jsonb end
    from unnest(p_plugins) as x
  on conflict (tenant_id, plugin_key) do update set enabled = true, valid_until = null,
    config = case when excluded.plugin_key = 'aira_assistant' then public.tenant_entitlements.config || jsonb_build_object('granted_by', 'plan', 'scope', 'complete') else public.tenant_entitlements.config end;
  update public.tenant_entitlements set enabled = false
  where tenant_id = p_tenant_id and plugin_key <> 'website_core' and not (plugin_key = any (p_plugins))
    and (plugin_key <> 'aira_assistant' or config ->> 'granted_by' = 'plan');
  perform private.audit(p_tenant_id, 'hq.plan_applied', 'tenant', p_tenant_id::text, jsonb_build_object('plan', p_plan, 'plugins', to_jsonb(p_plugins)), p_actor, 'platform_admin');
end $$;

revoke all on function public.hq_set_plugin(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.hq_set_plugin(uuid, uuid, text, boolean) to service_role;
revoke all on function public.hq_set_aira(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.hq_set_aira(uuid, uuid, text) to service_role;
revoke all on function public.hq_apply_plan(uuid, uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.hq_apply_plan(uuid, uuid, text, text[]) to service_role;

-- The demo school keeps Aira, recorded as an add-on on the website and portals.
update public.tenant_entitlements set config = config || jsonb_build_object('granted_by', 'addon', 'scope', 'complete')
 where plugin_key = 'aira_assistant';
