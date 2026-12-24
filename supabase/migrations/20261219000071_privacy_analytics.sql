-- Module 1 final batch 3 (slice 2D): privacy-safe website analytics. Cookieless; no IP address, user agent, fingerprint or
-- identifier of any person is stored. Only daily counters per page / event / referrer host / campaign / device class, plus a
-- daily-rotating one-way visitor hash that exists for at most two days and only to count unique visitors once.
-- Off by default: a school's principal turns it on, and chooses whether it needs visitor consent.

create table public.site_analytics_settings (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  mode text not null default 'off',
  retention_days integer not null default 395,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint site_analytics_mode check (mode in ('off', 'aggregate_only', 'consent_required')),
  constraint site_analytics_retention check (retention_days between 30 and 730)
);

create table public.site_analytics_daily (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day date not null,
  page_slug text not null default '',
  event_type text not null,
  referrer_host text not null default '',
  utm_source text not null default '',
  utm_medium text not null default '',
  utm_campaign text not null default '',
  device_class text not null default 'unknown',
  hits integer not null default 0,
  primary key (tenant_id, day, page_slug, event_type, referrer_host, utm_source, utm_medium, utm_campaign, device_class),
  constraint site_analytics_event check (event_type in ('page_view', 'form_view', 'form_submit', 'cta_click', 'download')),
  constraint site_analytics_device check (device_class in ('mobile', 'tablet', 'desktop', 'bot', 'unknown'))
);

create table public.site_analytics_daily_totals (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day date not null,
  page_views integer not null default 0,
  visitors integer not null default 0,
  events integer not null default 0,
  primary key (tenant_id, day)
);

-- Daily-rotating, one-way. The hash is computed by the server from values it never stores, and is deleted after two days.
create table public.site_analytics_visitors (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day date not null,
  visitor_hash text not null,
  primary key (tenant_id, day, visitor_hash),
  constraint site_analytics_hash_shape check (visitor_hash ~ '^[0-9a-f]{32,64}$')
);

alter table public.site_analytics_settings enable row level security;      alter table public.site_analytics_settings force row level security;
alter table public.site_analytics_daily enable row level security;         alter table public.site_analytics_daily force row level security;
alter table public.site_analytics_daily_totals enable row level security;  alter table public.site_analytics_daily_totals force row level security;
alter table public.site_analytics_visitors enable row level security;      alter table public.site_analytics_visitors force row level security;
revoke all on public.site_analytics_settings, public.site_analytics_daily, public.site_analytics_daily_totals, public.site_analytics_visitors from public, anon, authenticated;
create index site_analytics_visitors_day_idx on public.site_analytics_visitors (day);

create function public.site_analytics_settings_get(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.site_analytics_settings;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.site_analytics_settings where tenant_id = p_tenant;
  return jsonb_build_object('mode', coalesce(s.mode, 'off'), 'retention_days', coalesce(s.retention_days, 395));
end $$;

create function public.site_analytics_settings_set(p_actor uuid, p_tenant uuid, p_mode text, p_retention integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_mode not in ('off', 'aggregate_only', 'consent_required') or p_retention not between 30 and 730 then raise exception 'invalid analytics settings' using errcode = '22023'; end if;
  insert into public.site_analytics_settings (tenant_id, mode, retention_days, updated_by) values (p_tenant, p_mode, p_retention, p_actor)
    on conflict (tenant_id) do update set mode = excluded.mode, retention_days = excluded.retention_days, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_tenant, 'site.analytics_settings_changed', 'site_analytics', p_tenant::text, jsonb_build_object('mode', p_mode, 'retention_days', p_retention), p_actor, private.site_role(p_tenant, p_actor));
end $$;

-- Records one hit. Returns what happened so the caller can stay silent to the visitor in every case.
create function public.site_analytics_record(p_tenant uuid, p_event text, p_page_slug text, p_referrer_host text, p_utm_source text, p_utm_medium text, p_utm_campaign text, p_device text, p_visitor_hash text, p_consent boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.site_analytics_settings; v_day date := (now() at time zone 'Asia/Kolkata')::date;
        v_page text := lower(coalesce(p_page_slug, '')); v_ref text := lower(coalesce(p_referrer_host, ''));
        v_src text := lower(left(coalesce(p_utm_source, ''), 60)); v_med text := lower(left(coalesce(p_utm_medium, ''), 60)); v_cmp text := lower(left(coalesce(p_utm_campaign, ''), 80));
        v_dev text := coalesce(p_device, 'unknown'); v_new boolean;
begin
  select * into s from public.site_analytics_settings where tenant_id = p_tenant;
  if s.mode is null or s.mode = 'off' then return 'off'; end if;
  if s.mode = 'consent_required' and p_consent is not true then return 'no_consent'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant and status <> 'suspended') then return 'invalid'; end if;
  if p_event not in ('page_view', 'form_view', 'form_submit', 'cta_click', 'download') or v_dev not in ('mobile', 'tablet', 'desktop', 'bot', 'unknown') then return 'invalid'; end if;
  if v_dev = 'bot' then return 'invalid'; end if;
  if v_page !~ '^[a-z0-9/_-]{0,120}$' or v_ref !~ '^([a-z0-9-]+\.)+[a-z]{2,24}$|^$' or length(v_ref) > 120 then return 'invalid'; end if;
  if v_src !~ '^[a-z0-9._ -]*$' or v_med !~ '^[a-z0-9._ -]*$' or v_cmp !~ '^[a-z0-9._ -]*$' then v_src := '(other)'; v_med := ''; v_cmp := ''; end if;
  -- A flood of distinct values cannot grow storage without bound: past 2,000 combinations a day, new ones are folded into one bucket.
  if not exists (select 1 from public.site_analytics_daily where tenant_id = p_tenant and day = v_day and page_slug = v_page and event_type = p_event and referrer_host = v_ref and utm_source = v_src and utm_medium = v_med and utm_campaign = v_cmp and device_class = v_dev)
     and (select count(*) from public.site_analytics_daily where tenant_id = p_tenant and day = v_day) >= 2000 then
    v_page := '(other)'; v_ref := ''; v_src := '(other)'; v_med := ''; v_cmp := '';
  end if;
  insert into public.site_analytics_daily (tenant_id, day, page_slug, event_type, referrer_host, utm_source, utm_medium, utm_campaign, device_class, hits)
    values (p_tenant, v_day, v_page, p_event, v_ref, v_src, v_med, v_cmp, v_dev, 1)
    on conflict (tenant_id, day, page_slug, event_type, referrer_host, utm_source, utm_medium, utm_campaign, device_class) do update set hits = public.site_analytics_daily.hits + 1;
  v_new := false;
  if p_event = 'page_view' and p_visitor_hash ~ '^[0-9a-f]{32,64}$' then
    insert into public.site_analytics_visitors (tenant_id, day, visitor_hash) values (p_tenant, v_day, p_visitor_hash) on conflict do nothing;
    get diagnostics v_new = row_count;
  end if;
  insert into public.site_analytics_daily_totals (tenant_id, day, page_views, visitors, events)
    values (p_tenant, v_day, (p_event = 'page_view')::int, v_new::int, (p_event <> 'page_view')::int)
    on conflict (tenant_id, day) do update set page_views = public.site_analytics_daily_totals.page_views + (p_event = 'page_view')::int,
      visitors = public.site_analytics_daily_totals.visitors + v_new::int, events = public.site_analytics_daily_totals.events + (p_event <> 'page_view')::int;
  return 'recorded';
end $$;

create function public.site_analytics_summary(p_actor uuid, p_tenant uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'invalid range' using errcode = '22023'; end if;
  return jsonb_build_object('mode', coalesce((select mode from public.site_analytics_settings where tenant_id = p_tenant), 'off'),
    'totals', (select jsonb_build_object('page_views', coalesce(sum(page_views), 0), 'visitors', coalesce(sum(visitors), 0), 'events', coalesce(sum(events), 0)) from public.site_analytics_daily_totals where tenant_id = p_tenant and day between p_from and p_to),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'page_views', page_views, 'visitors', visitors, 'events', events) order by day) from public.site_analytics_daily_totals where tenant_id = p_tenant and day between p_from and p_to), '[]'::jsonb),
    'note', 'Visitors are counted once a day from a one-way hash that is deleted after two days; the same person on two days counts twice.');
end $$;

create function public.site_analytics_top(p_actor uuid, p_tenant uuid, p_dimension text, p_from date, p_to date, p_limit integer default 10) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_col text;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'invalid range' using errcode = '22023'; end if;
  v_col := case p_dimension when 'page' then 'page_slug' when 'referrer' then 'referrer_host' when 'campaign' then 'utm_campaign' when 'event' then 'event_type' when 'device' then 'device_class' end;
  if v_col is null then raise exception 'unknown dimension' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('value', v, 'hits', n) order by n desc, v)
    from (select case v_col when 'page_slug' then page_slug when 'referrer_host' then referrer_host when 'utm_campaign' then utm_campaign when 'event_type' then event_type else device_class end as v, sum(hits)::bigint as n
            from public.site_analytics_daily where tenant_id = p_tenant and day between p_from and p_to and (p_dimension <> 'campaign' or utm_campaign <> '') and (p_dimension <> 'referrer' or referrer_host <> '')
            group by 1 order by 2 desc, 1 limit greatest(1, least(p_limit, 50))) q), '[]'::jsonb);
end $$;

-- Scheduled: counters older than each school's retention window are erased; visitor hashes older than two days are erased for everyone.
create function public.site_analytics_purge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a integer; b integer; c integer;
begin
  delete from public.site_analytics_visitors where day < (now() at time zone 'Asia/Kolkata')::date - 2; get diagnostics a = row_count;
  delete from public.site_analytics_daily d using (select t.id as tenant_id, coalesce(s.retention_days, 395) as r from public.tenants t left join public.site_analytics_settings s on s.tenant_id = t.id) x
    where d.tenant_id = x.tenant_id and d.day < (now() at time zone 'Asia/Kolkata')::date - x.r; get diagnostics b = row_count;
  delete from public.site_analytics_daily_totals d using (select t.id as tenant_id, coalesce(s.retention_days, 395) as r from public.tenants t left join public.site_analytics_settings s on s.tenant_id = t.id) x
    where d.tenant_id = x.tenant_id and d.day < (now() at time zone 'Asia/Kolkata')::date - x.r; get diagnostics c = row_count;
  return jsonb_build_object('visitor_hashes', a, 'daily_rows', b, 'totals_rows', c);
end $$;

revoke all on function public.site_analytics_settings_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_analytics_settings_get(uuid, uuid) to service_role;
revoke all on function public.site_analytics_settings_set(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.site_analytics_settings_set(uuid, uuid, text, integer) to service_role;
revoke all on function public.site_analytics_record(uuid, text, text, text, text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.site_analytics_record(uuid, text, text, text, text, text, text, text, text, boolean) to service_role;
revoke all on function public.site_analytics_summary(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.site_analytics_summary(uuid, uuid, date, date) to service_role;
revoke all on function public.site_analytics_top(uuid, uuid, text, date, date, integer) from public, anon, authenticated;
grant execute on function public.site_analytics_top(uuid, uuid, text, date, date, integer) to service_role;
revoke all on function public.site_analytics_purge() from public, anon, authenticated;
grant execute on function public.site_analytics_purge() to service_role;
