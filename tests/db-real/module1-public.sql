-- Slice 2A: sitemap rows, circular authorisation, disclosure approval/withdrawal/expiry, tenant isolation. Real PostgreSQL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000001a1'),('00000000-0000-0000-0000-0000000001a2'),('00000000-0000-0000-0000-0000000001b1');
insert into public.tenants (id, slug, board, name, status, custom_domain) values
  ('30000000-0000-0000-0000-00000000000a','pub-a','CBSE','Public A','active','www.pub-a.example'),
  ('30000000-0000-0000-0000-00000000000b','pub-b','CBSE','Public B','active',null);
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('30000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000001a1','principal','active'),
  ('30000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000001a2','admin_staff','active'),
  ('30000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000001b1','principal','active');
\set A '''30000000-0000-0000-0000-00000000000a'''
\set B '''30000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000001a1'''
\set ED '''00000000-0000-0000-0000-0000000001a2'''
\set PB '''00000000-0000-0000-0000-0000000001b1'''

-- sitemap rows
insert into public.site_pages (tenant_id, slug, title, status, sort_order, seo) values
  (:A, '', 'Home', 'published', 0, '{}'), (:A, 'about', 'About', 'published', 1, '{}'), (:A, 'draft-page', 'Draft', 'draft', 2, '{}'),
  (:A, 'hidden', 'Hidden', 'published', 3, '{"robots":"noindex, follow"}'), (:A, 'old-name', 'Old', 'published', 4, '{}'),
  (:A, 'flagged', 'Flagged', 'published', 5, '{"noindex":"true"}'), (:B, 'only-b', 'B', 'published', 0, '{}');
select public.site_page_rename_slug(:PR, :A, (select id from public.site_pages where tenant_id = :A and slug = 'old-name'), 'new-name');
select pg_temp.ok('published indexable pages listed', (select count(*) = 3 from public.site_public_sitemap_entries(:A) where kind = 'page' and path in ('/', '/about', '/new-name')));
select pg_temp.ok('draft excluded', (select count(*) = 0 from public.site_public_sitemap_entries(:A) where path = '/draft-page'));
select pg_temp.ok('noindex (robots and flag) excluded', (select count(*) = 0 from public.site_public_sitemap_entries(:A) where path in ('/hidden', '/flagged')));
select pg_temp.ok('renamed page listed under the new path only', (select count(*) = 1 from public.site_public_sitemap_entries(:A) where path = '/new-name') and (select count(*) = 0 from public.site_public_sitemap_entries(:A) where path = '/old-name'));
select pg_temp.ok('the old path redirects with a 301', (select to_path = '/new-name' and status_code = 301 from public.site_public_redirect(:A, '/old-name')));
select pg_temp.ok('other school never appears', (select count(*) = 0 from public.site_public_sitemap_entries(:A) where path = '/only-b'));
select pg_temp.ok('limit is honoured', (select count(*) = 1 from public.site_public_sitemap_entries(:A, 1)));
select pg_temp.ok('domain function reports unverified custom domain', (select custom_domain = 'www.pub-a.example' and not verified from public.site_public_domain(:A)));
update public.tenants set custom_domain_verified_at = now() where id = :A;
select pg_temp.ok('verified once the domain is verified', (select verified from public.site_public_domain(:A)));

-- circulars: private by default, explicit authorisation, withdrawal and expiry
insert into public.school_announcements (id, tenant_id, title, body, audience_roles, status, publish_at) values
  ('40000000-0000-0000-0000-000000000001', :A, 'Winter break notice', 'School closes 25 Dec', array['all'], 'published', now() - interval '1 day'),
  ('40000000-0000-0000-0000-000000000002', :A, 'Staff meeting', 'Staff only', array['teacher'], 'published', now() - interval '1 day'),
  ('40000000-0000-0000-0000-000000000003', :A, 'Draft one', 'x', array['all'], 'draft', now()),
  ('40000000-0000-0000-0000-000000000004', :B, 'Other school', 'x', array['all'], 'published', now() - interval '1 day');
select pg_temp.ok('nothing public before authorisation', (select count(*) = 0 from public.site_public_circulars(:A)));
select pg_temp.fails('editor cannot authorise', format('select public.site_circular_authorise(%L,%L,%L)', :ED, :A, '40000000-0000-0000-0000-000000000001'), '42501');
select pg_temp.fails('staff-only announcement refused', format('select public.site_circular_authorise(%L,%L,%L)', :PR, :A, '40000000-0000-0000-0000-000000000002'), '55000');
select pg_temp.fails('draft announcement refused', format('select public.site_circular_authorise(%L,%L,%L)', :PR, :A, '40000000-0000-0000-0000-000000000003'), '55000');
select pg_temp.fails('other school announcement not found', format('select public.site_circular_authorise(%L,%L,%L)', :PR, :A, '40000000-0000-0000-0000-000000000004'), 'P0404');
select public.site_circular_authorise(:PR, :A, '40000000-0000-0000-0000-000000000001') as slug1 \gset
select public.site_circular_authorise(:PR, :A, '40000000-0000-0000-0000-000000000001') as slug2 \gset
select pg_temp.ok('authorising twice returns the same public slug', :'slug1' = :'slug2' and :'slug1' ~ '^winter-break-notice-[0-9a-f]{6}$');
select pg_temp.ok('circular is public with narrow columns', (select count(*) = 1 from public.site_public_circulars(:A) where title = 'Winter break notice'));
select pg_temp.ok('circular appears in sitemap by public slug, no id', (select count(*) = 1 from public.site_public_sitemap_entries(:A) where kind = 'circular' and path = '/circulars/' || :'slug1'));
select pg_temp.ok('authorise emitted one event', (select count(*) = 1 from public.domain_events where event_type = 'website.circular.published' and tenant_id = :A));
select pg_temp.ok('other school sees none of it', (select count(*) = 0 from public.site_public_circulars(:B)));
update public.school_announcements set audience_roles = array['teacher'] where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.ok('narrowing the audience pulls it off the public site at once', (select count(*) = 0 from public.site_public_circulars(:A)));
update public.school_announcements set audience_roles = array['all'] where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.ok('restored audience shows it again', (select count(*) = 1 from public.site_public_circulars(:A)));
select public.site_circular_withdraw(:PR, :A, '40000000-0000-0000-0000-000000000001', 'sent by mistake');
select public.site_circular_withdraw(:PR, :A, '40000000-0000-0000-0000-000000000001', 'sent by mistake');
select pg_temp.ok('withdrawn circular gone from public and sitemap', (select count(*) = 0 from public.site_public_circulars(:A)) and (select count(*) = 0 from public.site_public_sitemap_entries(:A) where kind = 'circular'));
select pg_temp.ok('withdrawal repeated is a no-op with one event', (select count(*) = 1 from public.domain_events where event_type = 'website.circular.withdrawn' and tenant_id = :A));
-- expiry sweep
select public.site_circular_authorise(:PR, :A, '40000000-0000-0000-0000-000000000001', now() + interval '1 hour') as slug3 \gset
update public.site_circular_publications set public_until = now() - interval '1 minute' where announcement_id = '40000000-0000-0000-0000-000000000001' and withdrawn_at is null;
select pg_temp.ok('expired circular not served even before the sweep runs', (select count(*) = 0 from public.site_public_circulars(:A)));
select pg_temp.ok('sweep reports one circular', (select public.site_run_publication_expiry() ->> 'circulars' = '1'));
select pg_temp.ok('second sweep does nothing', (select public.site_run_publication_expiry() ->> 'circulars' = '0'));

-- disclosures
insert into public.cbse_disclosures (id, tenant_id, section, item_key, label, value, document_url, is_public, expiry_date)
select * from (values
 ('50000000-0000-0000-0000-000000000001'::uuid, :A::uuid, (select min(e::text) from unnest(enum_range(null::public.cbse_section)) e)::public.cbse_section, 'affiliation_no', 'Affiliation number', '2132001', 'https://example.org/aff.pdf', true, null::timestamptz),
 ('50000000-0000-0000-0000-000000000002'::uuid, :A::uuid, (select min(e::text) from unnest(enum_range(null::public.cbse_section)) e)::public.cbse_section, 'fire_noc', 'Fire safety', 'valid', 'tenants/30000000-0000-0000-0000-00000000000a/private/fire.pdf', true, now() + interval '30 days'),
 ('50000000-0000-0000-0000-000000000003'::uuid, :A::uuid, (select min(e::text) from unnest(enum_range(null::public.cbse_section)) e)::public.cbse_section, 'internal_note', 'Internal', 'x', null, false, null)
) v(a,b,c,d,e,f,g,h,i);
select pg_temp.ok('nothing public until approved (even though is_public is true)', (select count(*) = 0 from public.site_public_disclosures(:A)));
select pg_temp.fails('editor cannot approve a disclosure', format('select public.site_disclosure_approve(%L,%L,%L)', :ED, :A, '50000000-0000-0000-0000-000000000001'), '42501');
select pg_temp.fails('private storage file cannot be published', format('select public.site_disclosure_approve(%L,%L,%L,true)', :PR, :A, '50000000-0000-0000-0000-000000000002'), '22023');
select pg_temp.fails('other school cannot approve our disclosure', format('select public.site_disclosure_approve(%L,%L,%L)', :PB, :A, '50000000-0000-0000-0000-000000000001'), '42501');
select pg_temp.fails('cannot approve another school''s row under our tenant', format('select public.site_disclosure_approve(%L,%L,%L)', :PB, :B, '50000000-0000-0000-0000-000000000001'), 'P0404');
select public.site_disclosure_approve(:PR, :A, '50000000-0000-0000-0000-000000000001', true);
select public.site_disclosure_approve(:PR, :A, '50000000-0000-0000-0000-000000000002', false);
select pg_temp.ok('approved items are public', (select count(*) = 2 from public.site_public_disclosures(:A)));
select pg_temp.ok('https document shown only when approved for publication', (select document_url = 'https://example.org/aff.pdf' from public.site_public_disclosures(:A) where item_key = 'affiliation_no'));
select pg_temp.ok('private storage key never returned', (select document_url is null from public.site_public_disclosures(:A) where item_key = 'fire_noc'));
select pg_temp.ok('non-public flag still respected', (select count(*) = 0 from public.site_public_disclosures(:A) where item_key = 'internal_note'));
select pg_temp.ok('sitemap lists the disclosure page once', (select count(*) = 1 from public.site_public_sitemap_entries(:A) where kind = 'disclosures'));
update public.cbse_disclosures set value = '2132002' where id = '50000000-0000-0000-0000-000000000001';
select pg_temp.ok('an edit after approval withdraws it from public until re-approved', (select count(*) = 0 from public.site_public_disclosures(:A) where item_key = 'affiliation_no'));
select pg_temp.ok('status reports it as awaiting approval', (select (public.site_disclosure_status(:PR, :A) ->> 'awaiting_approval')::int >= 2));
select public.site_disclosure_approve(:PR, :A, '50000000-0000-0000-0000-000000000001', true);
select pg_temp.ok('re-approval restores it', (select value = '2132002' from public.site_public_disclosures(:A) where item_key = 'affiliation_no'));
select public.site_disclosure_withdraw(:PR, :A, '50000000-0000-0000-0000-000000000001', 'under review');
select pg_temp.ok('withdrawn disclosure is gone', (select count(*) = 0 from public.site_public_disclosures(:A) where item_key = 'affiliation_no'));
select pg_temp.ok('withdrawal emitted an event', (select count(*) >= 1 from public.domain_events where event_type = 'website.disclosure.withdrawn' and tenant_id = :A));
update public.cbse_disclosures set expiry_date = now() - interval '1 minute' where id = '50000000-0000-0000-0000-000000000002';
select pg_temp.ok('expired disclosure not served before the sweep runs', (select count(*) = 0 from public.site_public_disclosures(:A) where item_key = 'fire_noc'));
select pg_temp.ok('expiry sweep notifies once', (select public.site_run_publication_expiry() ->> 'disclosures' = '1') and (select public.site_run_publication_expiry() ->> 'disclosures' = '0'));
select pg_temp.ok('other school sees no disclosures of ours', (select count(*) = 0 from public.site_public_disclosures(:B)));
select pg_temp.fails('disclosure approval cannot be pointed at another school', format('insert into public.site_disclosure_publications (tenant_id, disclosure_id, source_hash, approved_by) values (%L,%L,''h'',%L)', :B, '50000000-0000-0000-0000-000000000001', :PB), '42501');

-- privileges and RLS
set role anon;
select pg_temp.fails('anon cannot read circulars', format('select * from public.site_public_circulars(%L)', :A), '42501');
select pg_temp.fails('anon cannot read disclosures', format('select * from public.site_public_disclosures(%L)', :A), '42501');
select pg_temp.fails('anon cannot read sitemap rows', format('select * from public.site_public_sitemap_entries(%L)', :A), '42501');
select pg_temp.fails('anon cannot read publication tables', 'select * from public.site_disclosure_publications', '42501');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000001b1', false);
select pg_temp.ok('another school''s principal sees none of our publication rows', (select count(*) = 0 from public.site_disclosure_publications where tenant_id = '30000000-0000-0000-0000-00000000000a') and (select count(*) = 0 from public.site_circular_publications where tenant_id = '30000000-0000-0000-0000-00000000000a'));
select pg_temp.fails('authenticated cannot call the approval function directly', format('select public.site_disclosure_approve(%L,%L,%L)', :PB, :A, '50000000-0000-0000-0000-000000000001'), '42501');
reset role;
-- Slice 2A.1 (migration 065): the public projection carries self_attested; the old is_public flag never publishes by itself;
-- certificate issuer binding is platform-only, validated and unique.
insert into public.cbse_disclosures (id, tenant_id, section, item_key, label, value, is_public, self_attested)
  values ('50000000-0000-0000-0000-000000000009', :A, (select e from unnest(enum_range(null::public.cbse_section)) e limit 1), 'flag_only', 'Flag only', 'x', true, true);
select pg_temp.ok('a new is_public item is invisible until approved', (select count(*) = 0 from public.site_public_disclosures(:A) where item_key = 'flag_only') and (select is_public from public.cbse_disclosures where item_key = 'flag_only'));
select public.site_disclosure_approve(:PR, :A, '50000000-0000-0000-0000-000000000009');
select pg_temp.ok('after approval it is visible with self_attested', (select self_attested from public.site_public_disclosures(:A) where item_key = 'flag_only'));
select pg_temp.fails('issuer reference must be well formed', format('select public.site_bind_certificate_issuer(%L, ''short'')', :A), '23514');
select public.site_bind_certificate_issuer(:A, 'iss_ABCDEFGH12345678');
select pg_temp.ok('issuer bound for the school', (select certificate_issuer_ref = 'iss_ABCDEFGH12345678' from public.site_publication_settings where tenant_id = :A));
select pg_temp.fails('two schools cannot share an issuer reference', format('select public.site_bind_certificate_issuer(%L, ''iss_ABCDEFGH12345678'')', :B), '23505');
select pg_temp.fails('unknown school cannot be bound', 'select public.site_bind_certificate_issuer(''99999999-0000-0000-0000-000000000001'', ''iss_ZZZZZZZZ12345678'')', 'P0404');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000001a1', false);
select pg_temp.fails('even a principal cannot bind an issuer from the browser role', format('select public.site_bind_certificate_issuer(%L, ''iss_PRINCIPAL1234567'')', :A), '42501');
reset role;
\echo ALL SLICE 2A.1 DB TESTS PASSED
