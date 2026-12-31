-- Slice 2B: asset lifecycle on a real PostgreSQL. Storage objects are not touched here; the server-side copy is simulated by calling
-- site_asset_mark_public_ready, which is exactly what the server does after it has copied the object.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;
create or replace function pg_temp.key(p_tenant text, p_vis text, p_ext text default 'jpg') returns text language sql as $$ select 'tenants/' || p_tenant || '/' || p_vis || '/' || gen_random_uuid()::text || '.' || p_ext $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000002a1'),('00000000-0000-0000-0000-0000000002a2'),('00000000-0000-0000-0000-0000000002a3'),('00000000-0000-0000-0000-0000000002b1');
insert into public.tenants (id, slug, board, name, status) values ('60000000-0000-0000-0000-00000000000a','ast-a','CBSE','Assets A','active'),('60000000-0000-0000-0000-00000000000b','ast-b','CBSE','Assets B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('60000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000002a1','principal','active'),
  ('60000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000002a2','admin_staff','active'),
  ('60000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000002a3','teacher','active'),
  ('60000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000002b1','principal','active');
\set A '''60000000-0000-0000-0000-00000000000a'''
\set B '''60000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000002a1'''
\set ED '''00000000-0000-0000-0000-0000000002a2'''
\set TE '''00000000-0000-0000-0000-0000000002a3'''
\set PB '''00000000-0000-0000-0000-0000000002b1'''
select 'tenants/60000000-0000-0000-0000-00000000000a' as pa, 'tenants/60000000-0000-0000-0000-00000000000b' as pb \gset

-- register: authorisation, type, size, key shape
select pg_temp.fails('teacher cannot register', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :TE, :A), '42501');
select pg_temp.fails('another school cannot register under ours', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :PB, :A), '42501');
select pg_temp.fails('executable type refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.exe','application/x-msdownload',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :ED, :A), '22023');
select pg_temp.fails('svg and html refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.svg','image/svg+xml',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :ED, :A), '22023');
select pg_temp.fails('oversized image refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',9000000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :ED, :A), '22023');
select pg_temp.fails('zero size refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',0,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :ED, :A), '22023');
select pg_temp.fails('upload straight into the PUBLIC folder refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','public'))$q$, :ED, :A), '23514');
select pg_temp.fails('key under another school refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,pg_temp.key('60000000-0000-0000-0000-00000000000b','private'))$q$, :ED, :A), '23514');
select pg_temp.fails('path traversal key refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,'tenants/60000000-0000-0000-0000-00000000000a/private/../../x.jpg')$q$, :ED, :A), '23514');
select pg_temp.fails('arbitrary file name key refused', format($q$select public.site_asset_register(%L,%L,'gallery','a.jpg','image/jpeg',1000,'tenants/60000000-0000-0000-0000-00000000000a/private/shell.php')$q$, :ED, :A), '23514');
select pg_temp.fails('unknown category refused', format($q$select public.site_asset_register(%L,%L,'weird','a.jpg','image/jpeg',1000,pg_temp.key('60000000-0000-0000-0000-00000000000a','private'))$q$, :ED, :A), '23514');
select public.site_asset_register(:ED, :A, 'gallery', '../../Evil Name (1).JPG', 'image/jpeg', 2048, pg_temp.key('60000000-0000-0000-0000-00000000000a','private'), false, 'Science lab') as a1 \gset
select pg_temp.ok('hostile filename normalised', (select safe_filename ~ '^[a-z0-9._-]+$' and safe_filename not like '%..%' and safe_filename not like '%/%' from public.site_assets where id = :'a1'));
select pg_temp.ok('starts private and uploading, scanning not claimed', (select visibility = 'private' and processing_status = 'uploading' and scan_status = 'not_scanned' from public.site_assets where id = :'a1'));

-- complete: mismatch fails; success verifies; repeat is idempotent; duplicate detection
select public.site_asset_register(:ED, :A, 'gallery', 'bad.jpg', 'image/jpeg', 2048, pg_temp.key('60000000-0000-0000-0000-00000000000a','private')) as bad \gset
select pg_temp.ok('size mismatch fails verification', (select public.site_asset_complete(:ED, :A, :'bad', true, 99999, repeat('a', 64), 100, 100) ->> 'status' = 'failed'));
select pg_temp.fails('submit before verification refused', format('select public.site_asset_submit(%L,%L,%L)', :ED, :A, :'bad'), '55000');
select pg_temp.ok('verify ok', (select public.site_asset_complete(:ED, :A, :'a1', true, 2048, repeat('b', 64), 800, 600) ->> 'status' = 'verified'));
select pg_temp.ok('completion is idempotent', (select public.site_asset_complete(:ED, :A, :'a1', true, 2048, repeat('b', 64), 800, 600) ->> 'status' = 'verified'));
select pg_temp.ok('scan marked pending, never clean by default', (select scan_status = 'pending' from public.site_assets where id = :'a1'));
select public.site_asset_register(:ED, :A, 'gallery', 'same.jpg', 'image/jpeg', 2048, pg_temp.key('60000000-0000-0000-0000-00000000000a','private'), false, 'Copy') as a2 \gset
select pg_temp.ok('same content is detected as a duplicate', (select public.site_asset_complete(:ED, :A, :'a2', true, 2048, repeat('b', 64), 800, 600) ->> 'duplicate_of' = :'a1'));
select pg_temp.fails('absurd dimensions refused by the database', format('update public.site_assets set width = 20000, height = 20000 where id = %L', :'a1'), '23514');

-- publication: alt text, category, roles, scan policy
select public.site_asset_register(:ED, :A, 'private_document', 'fees.pdf', 'application/pdf', 5000, pg_temp.key('60000000-0000-0000-0000-00000000000a','private','pdf')) as pd \gset
select public.site_asset_complete(:ED, :A, :'pd', true, 5000, repeat('c', 64), null, null);
select pg_temp.fails('a private document can never be submitted', format('select public.site_asset_submit(%L,%L,%L)', :ED, :A, :'pd'), '55000');
select public.site_asset_register(:ED, :A, 'banner', 'noalt.png', 'image/png', 3000, pg_temp.key('60000000-0000-0000-0000-00000000000a','private','png')) as na \gset
select public.site_asset_complete(:ED, :A, :'na', true, 3000, repeat('d', 64), 1200, 400);
select pg_temp.fails('public image needs alt text', format('select public.site_asset_submit(%L,%L,%L)', :ED, :A, :'na'), '22023');
select pg_temp.fails('approve before submit refused', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'a1'), '55000');
select public.site_asset_submit(:ED, :A, :'a1');
select pg_temp.fails('editor cannot approve', format('select public.site_asset_approve(%L,%L,%L)', :ED, :A, :'a1'), '42501');
select pg_temp.fails('another school principal cannot approve', format('select public.site_asset_approve(%L,%L,%L)', :PB, :A, :'a1'), '42501');
update public.site_publication_settings set require_clean_scan = true where tenant_id = :A;
insert into public.site_publication_settings (tenant_id, require_clean_scan) values (:A, true) on conflict (tenant_id) do update set require_clean_scan = true;
select pg_temp.fails('school policy requiring a clean scan blocks approval while scanning is only pending', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'a1'), '55000');
update public.site_publication_settings set require_clean_scan = false where tenant_id = :A;
select public.site_asset_approve(:PR, :A, :'a1');
select pg_temp.ok('approved but not yet servable until the copy exists', (select visibility = 'approved_public' and public_ready_at is null and public_key like '%/public/%' from public.site_assets where id = :'a1') and (select count(*) = 0 from public.site_public_asset(:A, :'a1')));
select pg_temp.ok('approval asked the server to copy the object, once', (select count(*) = 1 from public.domain_events where event_type = 'website.asset.publish_requested' and payload->>'asset_id' = :'a1'));
select pg_temp.ok('mark ready after the copy', (select public.site_asset_mark_public_ready(:A, :'a1')));
select pg_temp.ok('marking ready twice does nothing', (select not public.site_asset_mark_public_ready(:A, :'a1')));
select pg_temp.ok('public lookup returns only narrow columns', (select alt_text = 'Science lab' and width = 800 from public.site_public_asset(:A, :'a1')));
select pg_temp.ok('another school cannot look it up', (select count(*) = 0 from public.site_public_asset(:B, :'a1')));
select pg_temp.fails('a private key can never be published without approval (direct update)', format('update public.site_assets set public_ready_at = now(), public_key = replace(storage_key, ''/private/'', ''/public/'') where id = %L', :'na'), '23514');

-- students: consent gate (Module 4 answers; the database refuses without it)
select public.site_asset_register(:ED, :A, 'event', 'sports.jpg', 'image/jpeg', 4000, pg_temp.key('60000000-0000-0000-0000-00000000000a','private'), true, 'Sports day') as st \gset
select public.site_asset_complete(:ED, :A, :'st', true, 4000, repeat('e', 64), 1000, 700);
select public.site_asset_submit(:ED, :A, :'st');
select pg_temp.fails('students shown, consent unknown: approval refused', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'st'), '55000');
select public.site_asset_set_consent(:A, :'st', 'source_unavailable', null);
select pg_temp.fails('consent source unavailable fails closed', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'st'), '55000');
select pg_temp.fails('media with students can never be marked consent-not-required', format('select public.site_asset_set_consent(%L,%L,''not_required'',null)', :A, :'st'), '22023');
select pg_temp.fails('verified consent needs a reference', format('select public.site_asset_set_consent(%L,%L,''verified'',null)', :A, :'st'), '22023');
select pg_temp.fails('the database itself refuses public + students + no consent', format('update public.site_assets set visibility = ''approved_public'', approved_by = %L where id = %L', :PR, :'st'), '23514');
select public.site_asset_set_consent(:A, :'st', 'verified', 'consent-2026-0042');
select public.site_asset_approve(:PR, :A, :'st');
select public.site_asset_mark_public_ready(:A, :'st');
select pg_temp.ok('with verified consent it is public', (select count(*) = 1 from public.site_public_asset(:A, :'st')));
select public.site_asset_consent_withdrawn(:A, 'consent-2026-0042') as cw \gset
select pg_temp.ok('withdrawing consent takes it down at once', :'cw'::int = 1 and (select visibility = 'private' and public_ready_at is null and public_key is null and consent_state = 'withdrawn' from public.site_assets where id = :'st'));
select pg_temp.ok('and asks the server to delete the public copy', (select count(*) = 1 from public.domain_events where event_type = 'website.asset.withdrawn' and payload->>'asset_id' = :'st' and payload->>'public_key' is not null));
select pg_temp.ok('no public lookup after withdrawal', (select count(*) = 0 from public.site_public_asset(:A, :'st')));
select public.site_asset_consent_withdrawn(:A, 'consent-2026-0042') as cw2 \gset
select pg_temp.ok('withdrawing again is a no-op', :'cw2'::int = 1 and (select count(*) = 1 from public.domain_events where event_type = 'website.asset.withdrawn' and payload->>'asset_id' = :'st'));

-- malware verdict
select public.site_asset_register(:ED, :A, 'gallery', 'virus.jpg', 'image/jpeg', 1500, pg_temp.key('60000000-0000-0000-0000-00000000000a','private'), false, 'x y z') as vi \gset
select public.site_asset_complete(:ED, :A, :'vi', true, 1500, repeat('f', 64), 100, 100);
select public.site_asset_set_scan(:A, :'vi', 'infected');
select pg_temp.ok('an infected file is quarantined and rejected', (select processing_status = 'quarantined' and visibility = 'rejected' from public.site_assets where id = :'vi'));
select pg_temp.fails('and cannot be submitted', format('select public.site_asset_submit(%L,%L,%L)', :ED, :A, :'vi'), '55000');

-- references: a page may use only published, ready assets; the use is then tracked and blocks archive and delete
insert into public.site_pages (id, tenant_id, slug, title, status) values ('61000000-0000-0000-0000-00000000000a', :A, 'campus', 'Campus', 'draft');
select public.site_revision_create(:ED, :A, '61000000-0000-0000-0000-00000000000a', 'en', 'Campus', '{}', jsonb_build_array(jsonb_build_object('block_type','gallery','content',jsonb_build_object('image','asset:' || :'na', 'alt','x'))), null) as rv0 \gset
select pg_temp.fails('a page using an unpublished asset cannot go live', format('select public.site_revision_publish(%L,%L,%L)', :ED, :A, :'rv0'), '55000');
select public.site_revision_create(:ED, :A, '61000000-0000-0000-0000-00000000000a', 'en', 'Campus', '{}', jsonb_build_array(jsonb_build_object('block_type','gallery','content',jsonb_build_object('image','asset:' || :'a1', 'alt','x'))), :'rv0') as rv1 \gset
select public.site_revision_publish(:ED, :A, :'rv1');
select pg_temp.ok('publishing recorded the use', (select count(*) = 1 from public.site_asset_references where asset_id = :'a1' and ref_id = :'rv1' and page_slug = 'campus' and released_at is null));
select pg_temp.fails('cannot archive while a published page uses it', format('select public.site_asset_archive(%L,%L,%L)', :PR, :A, :'a1'), '55000');
select pg_temp.ok('delete preview explains why', (select not (j ->> 'can_delete')::boolean and j::text like '%references%' from (select public.site_asset_delete_preview(:ED, :A, :'a1') j) x));
select pg_temp.fails('delete refused', format('select public.site_asset_delete(%L,%L,%L)', :PR, :A, :'a1'), '55000');
select pg_temp.ok('usage lists the page', (select public.site_asset_usage(:ED, :A, :'a1')::text like '%campus%'));
-- replacement
select public.site_asset_register(:ED, :A, 'gallery', 'new.jpg', 'image/jpeg', 2100, pg_temp.key('60000000-0000-0000-0000-00000000000a','private'), false, 'New lab') as a3 \gset
select public.site_asset_complete(:ED, :A, :'a3', true, 2100, repeat('9', 64), 800, 600);
select pg_temp.fails('replacement must be published first', format('select public.site_asset_replace(%L,%L,%L,%L)', :PR, :A, :'a1', :'a3'), '55000');
select public.site_asset_submit(:ED, :A, :'a3'); select public.site_asset_approve(:PR, :A, :'a3'); select public.site_asset_mark_public_ready(:A, :'a3');
select public.site_asset_replace(:PR, :A, :'a1', :'a3')::text as rep \gset
select pg_temp.ok('replace returns the pages that still need a new revision', :'rep' like '%campus%' and (select replaced_by = :'a3' from public.site_assets where id = :'a1'));
-- withdrawal while referenced: allowed, flagged, page cache slug in the event; the published revision itself is untouched
select public.site_asset_withdraw(:PR, :A, :'a1', 'wrong photo');
select pg_temp.ok('references flagged broken, revision content unchanged', (select broken_at is not null from public.site_asset_references where asset_id = :'a1' and released_at is null) and (select blocks::text like '%asset:%' from public.site_page_revisions where id = :'rv1'));
select pg_temp.ok('the event names the affected page, not the whole site', (select payload->'slugs' = '["campus"]'::jsonb from public.domain_events where event_type = 'website.asset.withdrawn' and payload->>'asset_id' = :'a1'));
select pg_temp.fails('rolling back to a revision that uses a withdrawn asset is refused', format('select public.site_page_rollback(%L,%L,%L,''en'',%L,''restore it please'')', :PR, :A, '61000000-0000-0000-0000-00000000000a', :'rv1'), '55000');
-- superseding the page releases the live use
select public.site_revision_create(:ED, :A, '61000000-0000-0000-0000-00000000000a', 'en', 'Campus 2', '{}', jsonb_build_array(jsonb_build_object('block_type','gallery','content',jsonb_build_object('image','asset:' || :'a3', 'alt','x'))), :'rv1') as rv2 \gset
select public.site_revision_publish(:ED, :A, :'rv2');
select pg_temp.ok('old use released, new use tracked', (select count(*) = 0 from public.site_asset_references where asset_id = :'a1' and released_at is null) and (select count(*) = 1 from public.site_asset_references where asset_id = :'a3' and released_at is null));
select public.site_asset_archive(:PR, :A, :'a1', 'replaced');
select pg_temp.ok('archived once unused', (select visibility = 'archived' from public.site_assets where id = :'a1'));
-- deletion: tombstone, event, retention
update public.site_assets set retention_until = now() + interval '30 days' where id = :'bad';
select pg_temp.fails('retention period blocks deletion', format('select public.site_asset_delete(%L,%L,%L)', :PR, :A, :'bad'), '55000');
update public.site_assets set retention_until = null where id = :'bad';
select public.site_asset_delete(:PR, :A, :'bad');
select pg_temp.ok('deleted: tombstone keeps the audit trail but not the name', (select deleted_at is not null and original_filename is null from public.site_assets where id = :'bad') and (select count(*) = 1 from public.domain_events where event_type = 'website.asset.purge_requested' and payload->>'asset_id' = :'bad'));
-- orphans and integrity
select pg_temp.ok('unreferenced assets are listed as orphans (bounded)', (select count(*) >= 1 from public.site_asset_orphans(:ED, :A, 0, 50)) and (select count(*) = 0 from public.site_asset_orphans(:ED, :A, 0, 50) where id = :'a3'));
select pg_temp.ok('integrity report', (select public.site_asset_integrity(:ED, :A) ? 'broken_references'));
-- history is append-only
select pg_temp.fails('history cannot be edited', 'update public.site_asset_history set reason = ''x''', '42501');
select pg_temp.ok('lifecycle recorded', (select count(*) >= 5 from public.site_asset_history where asset_id = :'a1'));

-- RLS and privileges
set role anon;
select pg_temp.fails('anon cannot read assets', 'select * from public.site_assets', '42501');
select pg_temp.fails('anon cannot call the public asset function', format('select * from public.site_public_asset(%L,%L)', :A, :'a3'), '42501');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000002b1', false);
select pg_temp.ok('another school sees none of our assets or references', (select count(*) = 0 from public.site_assets where tenant_id = '60000000-0000-0000-0000-00000000000a') and (select count(*) = 0 from public.site_asset_references where tenant_id = '60000000-0000-0000-0000-00000000000a'));
select pg_temp.fails('authenticated cannot call asset functions', format('select public.site_asset_approve(%L,%L,%L)', :PB, :A, :'a3'), '42501');
select pg_temp.fails('authenticated cannot write assets', format('update public.site_assets set visibility = ''approved_public'' where id = %L', :'a3'), '42501');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000002a2', false);
select pg_temp.ok('our editor sees our assets', (select count(*) > 0 from public.site_assets));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000002a3', false);
select pg_temp.ok('a teacher sees none', (select count(*) = 0 from public.site_assets));
reset role;
\echo ALL SLICE 2B DB TESTS PASSED
