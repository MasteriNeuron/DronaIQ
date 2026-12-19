-- Final batch 3 (slice 2D): privacy-safe analytics. Real PostgreSQL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000007a1'),('00000000-0000-0000-0000-0000000007a2'),('00000000-0000-0000-0000-0000000007b1');
insert into public.tenants (id, slug, board, name, status) values ('74000000-0000-0000-0000-00000000000a','an-a','CBSE','Analytics A','active'),('74000000-0000-0000-0000-00000000000b','an-b','CBSE','Analytics B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('74000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000007a1','principal','active'),
  ('74000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000007a2','admin_staff','active'),
  ('74000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000007b1','principal','active');
\set A '''74000000-0000-0000-0000-00000000000a'''
\set B '''74000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000007a1'''
\set ED '''00000000-0000-0000-0000-0000000007a2'''
\set PB '''00000000-0000-0000-0000-0000000007b1'''
\set H1 '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set H2 '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

select public.site_analytics_record(:A, 'page_view', 'about', 'google.com', '', '', '', 'mobile', :H1, true) as r0 \gset
select pg_temp.ok('analytics is off until a principal turns it on', :'r0' = 'off' and (select count(*) from public.site_analytics_daily where tenant_id = :A) = 0);
select pg_temp.fails('an editor cannot change settings', format('select public.site_analytics_settings_set(%L,%L,%L,%s)', :ED, :A, 'aggregate_only', 395), '42501');
select pg_temp.fails('invalid retention is refused', format('select public.site_analytics_settings_set(%L,%L,%L,%s)', :PR, :A, 'aggregate_only', 10), '22023');
select pg_temp.fails('another school''s principal cannot change them', format('select public.site_analytics_settings_set(%L,%L,%L,%s)', :PB, :A, 'aggregate_only', 395), '42501');
select public.site_analytics_settings_set(:PR, :A, 'aggregate_only', 395);
select pg_temp.ok('turning it on is audited', exists (select 1 from public.dpdp_audit_logs where tenant_id = :A and action = 'site.analytics_settings_changed'));

select public.site_analytics_record(:A, 'page_view', 'about', 'google.com', 'newsletter', 'email', 'spring', 'mobile', :H1, null) as a1 \gset
select public.site_analytics_record(:A, 'page_view', 'about', 'google.com', 'newsletter', 'email', 'spring', 'mobile', :H1, null) as a2 \gset
select public.site_analytics_record(:A, 'page_view', 'admissions', '', '', '', '', 'desktop', :H2, null) as a3 \gset
select public.site_analytics_record(:A, 'form_submit', 'admissions', '', '', '', '', 'desktop', null, null) as a4 \gset
select pg_temp.ok('hits are recorded', :'a1' = 'recorded' and :'a2' = 'recorded' and :'a3' = 'recorded' and :'a4' = 'recorded');
select pg_temp.ok('counts are aggregated, with unique visitors counted once a day', (select page_views = 3 and visitors = 2 and events = 1 from public.site_analytics_daily_totals where tenant_id = :A));
select pg_temp.ok('the same page and source folds into one row', (select hits from public.site_analytics_daily where tenant_id = :A and page_slug = 'about' and event_type = 'page_view') = 2);
select pg_temp.ok('no table holds an address, agent or identifier column', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'site_analytics%' and (column_name ~ '(^|_)(ip|ua|agent|user_id|email|phone|cookie|session)(_|$)')));

select public.site_analytics_record(:A, 'page_view', 'x', '', '', '', '', 'bot', null, null) as bad1 \gset
select public.site_analytics_record(:A, 'bogus', 'x', '', '', '', '', 'desktop', null, null) as bad2 \gset
select public.site_analytics_record(:A, 'page_view', 'Bad Path!!', '', '', '', '', 'desktop', null, null) as bad3 \gset
select public.site_analytics_record(:A, 'page_view', 'x', 'not a host', '', '', '', 'desktop', null, null) as bad4 \gset
select pg_temp.ok('bots, unknown events, odd paths and odd hosts are dropped', :'bad1' = 'invalid' and :'bad2' = 'invalid' and :'bad3' = 'invalid' and :'bad4' = 'invalid');
select public.site_analytics_record(:A, 'page_view', 'x', '', '<script>', '', '', 'desktop', null, null) as odd \gset
select pg_temp.ok('odd campaign text is folded into one bucket, never stored', :'odd' = 'recorded' and not exists (select 1 from public.site_analytics_daily where utm_source like '%<%'));

-- consent mode
select public.site_analytics_settings_set(:PR, :A, 'consent_required', 395);
select public.site_analytics_record(:A, 'page_view', 'about', '', '', '', '', 'mobile', :H1, false) as c1 \gset
select public.site_analytics_record(:A, 'page_view', 'about', '', '', '', '', 'mobile', :H1, null) as c2 \gset
select pg_temp.ok('without consent nothing is recorded', :'c1' = 'no_consent' and :'c2' = 'no_consent');
select public.site_analytics_record(:A, 'page_view', 'consented', '', '', '', '', 'mobile', :H1, true) as c3 \gset
select pg_temp.ok('with consent it is', :'c3' = 'recorded');

-- isolation
select public.site_analytics_record(:B, 'page_view', 'about', '', '', '', '', 'mobile', :H1, true) as bo \gset
select pg_temp.ok('a school with analytics off records nothing', :'bo' = 'off' and (select count(*) from public.site_analytics_daily where tenant_id = :B) = 0);
select pg_temp.fails('another school cannot read this school''s summary', format('select public.site_analytics_summary(%L,%L,current_date-7,current_date)', :PB, :A), '42501');

-- reporting
select pg_temp.ok('summary totals', (public.site_analytics_summary(:ED, :A, current_date - 7, current_date + 1) -> 'totals' ->> 'page_views')::int >= 3);
select pg_temp.ok('top pages', (public.site_analytics_top(:ED, :A, 'page', current_date - 7, current_date + 1, 5) -> 0 ->> 'value') = 'about');
select pg_temp.ok('top campaigns skip empty values', (select bool_and(e ->> 'value' <> '') from jsonb_array_elements(public.site_analytics_top(:ED, :A, 'campaign', current_date - 7, current_date + 1, 5)) e));
select pg_temp.fails('unknown dimension is refused', format('select public.site_analytics_top(%L,%L,%L,current_date-7,current_date,5)', :ED, :A, 'ip'), '22023');
select pg_temp.fails('a range over a year is refused', format('select public.site_analytics_summary(%L,%L,current_date-400,current_date)', :ED, :A), '22023');

-- cardinality cap
insert into public.site_analytics_daily (tenant_id, day, page_slug, event_type, hits)
  select :A, (now() at time zone 'Asia/Kolkata')::date, 'p' || g, 'cta_click', 1 from generate_series(1, 2100) g on conflict do nothing;
select public.site_analytics_record(:A, 'cta_click', 'brand-new-page', 'new.example.com', '', '', '', 'desktop', null, true) as cap \gset
select pg_temp.ok('past the daily combination cap new values fold into one bucket', :'cap' = 'recorded' and exists (select 1 from public.site_analytics_daily where tenant_id = :A and page_slug = '(other)' and event_type = 'cta_click') and not exists (select 1 from public.site_analytics_daily where page_slug = 'brand-new-page'));

-- retention
insert into public.site_analytics_daily (tenant_id, day, page_slug, event_type, hits) values (:A, current_date - 500, 'old', 'page_view', 1);
insert into public.site_analytics_daily_totals (tenant_id, day, page_views) values (:A, current_date - 500, 1);
insert into public.site_analytics_visitors (tenant_id, day, visitor_hash) values (:A, current_date - 5, 'cccccccccccccccccccccccccccccccc');
select public.site_analytics_purge() as pg \gset
select pg_temp.ok('old counters and stale visitor hashes are erased', not exists (select 1 from public.site_analytics_daily where page_slug = 'old') and not exists (select 1 from public.site_analytics_visitors where day < current_date - 3) and (:'pg'::jsonb ->> 'daily_rows')::int >= 1);
select pg_temp.ok('recent data survives', exists (select 1 from public.site_analytics_daily where tenant_id = :A and page_slug = 'about'));

set role anon;
select pg_temp.fails('anon cannot read counters', 'select count(*) from public.site_analytics_daily', '42501');
select pg_temp.fails('anon cannot record', format('select public.site_analytics_record(%L,%L,%L,%L,%L,%L,%L,%L,null,true)', :A, 'page_view', 'x', '', '', '', '', 'desktop'), '42501');
reset role;

\echo ALL ANALYTICS DB TESTS PASSED
