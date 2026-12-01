-- DronaIQ 045: annual plans, and the ERP and intelligence layer as sellable add-ons.
--
-- Until now every school got the whole ERP and every intelligence feature free; only 11 add-ons were sold. Plans (lib/plans/catalog.ts)
-- now switch on a bundle of entitlements: school_erp (the ERP), and ai_suite, ops_intelligence, finance_intelligence and
-- academic_intelligence (the intelligence layer). The application checks them (lib/plugins/registry.ts `requires`).
--
-- Nothing is taken away from an existing school: every school that exists when this runs gets the five new entitlements, valid for
-- as long as its current entitlements are (a trial keeps its trial end; a paid school keeps no end date).

insert into public.plugin_catalog (key, name, description, metered) values
  ('school_erp',            'School ERP',               'Students, staff, attendance, timetable, homework, exams, fees, portals, accounting and campus operations', false),
  ('ai_suite',              'Institutional AI',         'Ask the MIS in plain words, AI briefs, knowledge base and AI workspace', false),
  ('ops_intelligence',      'Campus early warnings',    'Seven risk scans across attendance, fees, documents, transport and compliance', false),
  ('finance_intelligence',  'Financial intelligence',   'Cash-flow forecast and anomaly review on the school''s books', false),
  ('academic_intelligence', 'Academic intelligence',    'Competency tracking, learning gaps and interventions', false)
on conflict (key) do nothing;

update public.plugin_catalog set marketplace_status = 'available'
where key in ('school_erp', 'ai_suite', 'ops_intelligence', 'finance_intelligence', 'academic_intelligence');

-- the plan a school is on (null = none recorded yet: trial, or a school set up before plans)
alter table public.tenants add column if not exists plan text;
alter table public.tenants drop constraint if exists tenants_plan_check;
alter table public.tenants add constraint tenants_plan_check check (plan is null or plan in ('website', 'foundation', 'growth', 'scholar_pro', 'enterprise'));

-- grandfather every existing school
insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, valid_until)
select t.id, k.key, true, 'pro',
       (select case when count(*) = 0 or bool_or(e.valid_until is null) then null else max(e.valid_until) end
          from public.tenant_entitlements e where e.tenant_id = t.id and e.enabled)
from public.tenants t
cross join (values ('school_erp'), ('ai_suite'), ('ops_intelligence'), ('finance_intelligence'), ('academic_intelligence')) as k(key)
on conflict (tenant_id, plugin_key) do nothing;

-- HQ may switch any catalogued add-on on or off for a school (website_core stays as provisioned)
create or replace function public.hq_set_plugin(p_actor uuid, p_tenant_id uuid, p_plugin text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plugin = 'website_core' or not exists (select 1 from public.plugin_catalog where key = p_plugin) then
    raise exception 'not a toggleable paid plugin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier)
  values (p_tenant_id, p_plugin, p_enabled, 'pro')
  on conflict (tenant_id, plugin_key) do update set enabled = excluded.enabled, valid_until = case when excluded.enabled then null else public.tenant_entitlements.valid_until end;
  perform private.audit(p_tenant_id, 'hq.plugin_set', 'plugin', p_plugin, jsonb_build_object('enabled', p_enabled), p_actor, 'platform_admin');
end $$;

-- HQ puts a school on a plan: records it, switches on exactly the plan's add-ons (no end date) and switches off the other sellable ones.
-- The list of add-ons comes from the application (lib/plans/catalog.ts), the one source of truth for what each plan contains.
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
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, valid_until)
  select p_tenant_id, x, true, 'pro', null from unnest(p_plugins) as x
  on conflict (tenant_id, plugin_key) do update set enabled = true, valid_until = null;
  update public.tenant_entitlements set enabled = false
  where tenant_id = p_tenant_id and plugin_key <> 'website_core' and not (plugin_key = any (p_plugins));
  perform private.audit(p_tenant_id, 'hq.plan_applied', 'tenant', p_tenant_id::text, jsonb_build_object('plan', p_plan, 'plugins', to_jsonb(p_plugins)), p_actor, 'platform_admin');
end $$;

revoke all on function public.hq_set_plugin(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.hq_set_plugin(uuid, uuid, text, boolean) to service_role;
revoke all on function public.hq_apply_plan(uuid, uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.hq_apply_plan(uuid, uuid, text, text[]) to service_role;

-- the HQ school list also shows the plan
create or replace function public.hq_schools(p_search text default null) returns jsonb
language sql security definer set search_path = '' stable
as $$
  select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'name', t.name, 'city', t.city, 'state', t.state, 'board', t.board,
      'status', t.status, 'created_at', t.created_at, 'plan', t.plan,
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
revoke all on function public.hq_schools(text) from public, anon, authenticated;
grant execute on function public.hq_schools(text) to service_role;
