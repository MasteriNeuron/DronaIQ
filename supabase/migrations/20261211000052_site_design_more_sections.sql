-- DronaIQ 052 (replaces the function of 051; same checks): a school's principal or office staff choose their own website look (layout, colours, nav bar, buttons
-- and section designs) from the school admin console. Only the server calls this, after its own role check; the
-- function checks the role again and accepts only the design keys and value shapes the website understands.

-- Adds seven section designs to the keys a school may save: principal's desk, academics, notice board, admissions form,
-- faculty, photo gallery and top bar, the five Look keys (card style, background, motion, heading font, text font) and the accent colours level.
create or replace function public.school_set_site_design(p_actor uuid, p_tenant_id uuid, p_design jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  k text;
  v jsonb;
  allowed constant text[] := array['layout', 'palette', 'hero', 'nav', 'button', 'nums', 'why', 'fac', 'adm', 'events', 'clubs', 'faq', 'tour', 'accr', 'news', 'contact', 'foot', 'desk', 'acad', 'notice', 'admf', 'facu', 'gal', 'topbar', 'lks', 'lkb', 'lka', 'lkh', 'lkt', 'acc'];
  clean jsonb := '{}'::jsonb;
  cleared text[] := '{}';
begin
  if not exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text in ('principal', 'admin_staff', 'super_admin')
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_design is null or jsonb_typeof(p_design) <> 'object' then raise exception 'design must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(p_design) loop
    if not (k = any (allowed)) then raise exception 'unknown design key %', k using errcode = '22023'; end if;
    if v = 'null'::jsonb or v = '""'::jsonb then cleared := cleared || k;
    elsif jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[A-Za-z0-9-]{1,40}$' then raise exception 'bad value for %', k using errcode = '22023';
    else clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  update public.tenants
     set brand_config = jsonb_set(coalesce(brand_config, '{}'::jsonb), '{design}',
                                  ((coalesce(brand_config -> 'design', '{}'::jsonb)) - cleared) || clean)
   where id = p_tenant_id;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'site.design_set', 'tenant', p_tenant_id::text, jsonb_build_object('set', clean, 'cleared', to_jsonb(cleared)), p_actor, 'school_admin');
end $$;

revoke all on function public.school_set_site_design(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.school_set_site_design(uuid, uuid, jsonb) to service_role;
