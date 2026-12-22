-- 048: Aira, the school assistant, becomes a separately billed service that only the DronaIQ super admin switches on.
--
-- Until now Aira came with the Parent AI add-on (Growth plan and above). From here on it is its own add-on,
-- `aira_assistant`, charged to each school on the basis of the service, and:
--   * only a platform admin marked as super admin can switch it on or off for a school (hq_set_plugin);
--   * no plan contains it, and applying a plan never switches it on or off (hq_apply_plan);
--   * the demo school gets it, so visitors can try it (recorded in the audit log as the super admin's action).
-- Schools that had Parent AI keep Parent AI; they get Aira when the super admin switches it on for them.

insert into public.plugin_catalog (key, name, description, metered, marketplace_status)
values ('aira_assistant', 'Aira school assistant',
        'The school''s personal assistant on its website and portals, answering from the school''s own information. Billed by service; switched on by the DronaIQ team.',
        true, 'available')
on conflict (key) do nothing;

-- Super admin: a platform admin who may also grant services such as Aira.
alter table public.platform_admins add column if not exists is_super boolean not null default false;
update public.platform_admins set is_super = true where lower(email) = 'tcsshubham5@gmail.com';

create or replace function public.is_super_admin(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = p_user_id and is_super);
$$;

create or replace function public.hq_set_plugin(p_actor uuid, p_tenant_id uuid, p_plugin text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plugin = 'website_core' or not exists (select 1 from public.plugin_catalog where key = p_plugin) then
    raise exception 'not a toggleable paid plugin' using errcode = '22023';
  end if;
  -- Aira is a billed service: only the super admin switches it on or off.
  if p_plugin = 'aira_assistant' and not public.is_super_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier)
  values (p_tenant_id, p_plugin, p_enabled, 'pro')
  on conflict (tenant_id, plugin_key) do update set enabled = excluded.enabled, valid_until = case when excluded.enabled then null else public.tenant_entitlements.valid_until end;
  perform private.audit(p_tenant_id, 'hq.plugin_set', 'plugin', p_plugin, jsonb_build_object('enabled', p_enabled), p_actor, 'platform_admin');
end $$;

-- A plan never contains Aira, and applying one leaves Aira as the super admin set it.
create or replace function public.hq_apply_plan(p_actor uuid, p_tenant_id uuid, p_plan text, p_plugins text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare bad text;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plan is null or p_plan not in ('website', 'foundation', 'growth', 'scholar_pro', 'enterprise') then raise exception 'unknown plan' using errcode = '22023'; end if;
  if p_plugins is null or cardinality(p_plugins) = 0 then raise exception 'a plan needs add-ons' using errcode = '22023'; end if;
  if 'aira_assistant' = any (p_plugins) then raise exception 'Aira is a separate service, not part of a plan' using errcode = '22023'; end if;
  select x into bad from unnest(p_plugins) as x where not exists (select 1 from public.plugin_catalog c where c.key = x) limit 1;
  if bad is not null then raise exception 'unknown add-on %', bad using errcode = '22023'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;

  update public.tenants set plan = p_plan where id = p_tenant_id;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, valid_until)
  select p_tenant_id, x, true, 'pro', null from unnest(p_plugins) as x
  on conflict (tenant_id, plugin_key) do update set enabled = true, valid_until = null;
  update public.tenant_entitlements set enabled = false
  where tenant_id = p_tenant_id and plugin_key not in ('website_core', 'aira_assistant') and not (plugin_key = any (p_plugins));
  perform private.audit(p_tenant_id, 'hq.plan_applied', 'tenant', p_tenant_id::text, jsonb_build_object('plan', p_plan, 'plugins', to_jsonb(p_plugins)), p_actor, 'platform_admin');
end $$;

revoke all on function public.is_super_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_super_admin(uuid) to service_role;
revoke all on function public.hq_set_plugin(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.hq_set_plugin(uuid, uuid, text, boolean) to service_role;
revoke all on function public.hq_apply_plan(uuid, uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.hq_apply_plan(uuid, uuid, text, text[]) to service_role;

-- The demo school shows Aira to visitors.
do $$
declare v_tenant uuid; v_super uuid;
begin
  select id into v_tenant from public.tenants where slug = 'demo-cbse' and (brand_config ->> 'demo')::boolean is true;
  select user_id into v_super from public.platform_admins where is_super order by created_at limit 1;
  if v_tenant is not null and v_super is not null then
    perform public.hq_set_plugin(v_super, v_tenant, 'aira_assistant', true);
  end if;
end $$;
