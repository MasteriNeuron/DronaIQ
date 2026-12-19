-- Slice 2B.1: the legacy media publication bypass is closed. Real PostgreSQL. Storage and the CDN are not involved: the server-side copy is
-- simulated by site_asset_mark_public_ready, exactly as in the asset tests.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;
create or replace function pg_temp.key(p_tenant text, p_vis text) returns text language sql as $$ select 'tenants/' || p_tenant || '/' || p_vis || '/' || gen_random_uuid()::text || '.jpg' $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000003a1'),('00000000-0000-0000-0000-0000000003a2'),('00000000-0000-0000-0000-0000000003a3'),('00000000-0000-0000-0000-0000000003b1');
insert into public.tenants (id, slug, board, name, status) values ('61000000-0000-0000-0000-00000000000a','mc-a','CBSE','Media A','active'),('61000000-0000-0000-0000-00000000000b','mc-b','CBSE','Media B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('61000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000003a1','principal','active'),
  ('61000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000003a2','admin_staff','active'),
  ('61000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000003a3','teacher','active'),
  ('61000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000003b1','principal','active');
\set A '''61000000-0000-0000-0000-00000000000a'''
\set B '''61000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000003a1'''
\set ED '''00000000-0000-0000-0000-0000000003a2'''
\set TE '''00000000-0000-0000-0000-0000000003a3'''
\set PB '''00000000-0000-0000-0000-0000000003b1'''
select 'tenants/61000000-0000-0000-0000-00000000000a' as pa \gset

-- Helper: an asset that is verified, submitted, approved and "copied".
create or replace function pg_temp.public_asset(p_actor uuid, p_approver uuid, p_tenant uuid, p_students boolean, p_consent_ref text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := public.site_asset_register(p_actor, p_tenant, 'gallery', 'p.jpg', 'image/jpeg', 4000, pg_temp.key(p_tenant::text, 'private'), p_students, 'Photo');
  perform public.site_asset_complete(p_actor, p_tenant, v, true, 4000, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 800, 600);
  if p_students then perform public.site_asset_set_consent(p_tenant, v, 'verified', p_consent_ref); end if;
  perform public.site_asset_submit(p_actor, p_tenant, v);
  perform public.site_asset_approve(p_approver, p_tenant, v);
  perform public.site_asset_mark_public_ready(p_tenant, v);
  return v; end $$;

-- 1. unauthorised direct database publication: ordinary writes cannot set it up
insert into public.campus_media (tenant_id, storage_key, contains_students, parental_consent_verified, consent_verified_at, is_public)
  values (:A, :'pa' || '/public/direct.jpg', true, true, now(), true) returning id as d1 \gset
select pg_temp.ok('a direct insert cannot create a public row or assert consent', (select not is_public and not parental_consent_verified and legacy_state = 'legacy_unreviewed' and consent_verified_at is null from public.campus_media where id = :'d1'));
select pg_temp.fails('a direct update cannot publish an unlinked row', format('update public.campus_media set is_public = true where id = %L', :'d1'), '55000');
select pg_temp.fails('a direct update cannot assert consent', format('update public.campus_media set parental_consent_verified = true, consent_verified_at = now() where id = %L', :'d1'), '42501');
select pg_temp.fails('a direct update cannot call a student row "no students" and classify it', format($q$update public.campus_media set contains_students = false, legacy_state = 'classified_no_students', classified_by = %L, classified_at = now() where id = %L$q$, :PR, :'d1'), '55000');
set role authenticated;
select pg_temp.fails('an editor session cannot write campus_media directly (RLS / privileges)', format($q$insert into public.campus_media (tenant_id, storage_key, is_public) values (%L, %L, true)$q$, :A, :'pa' || '/public/x.jpg'), '42501');
select pg_temp.ok('a session without membership reads no rows from the table', (select count(*) = 0 from public.campus_media));
reset role;

-- 2. rows that predate the lifecycle (simulated with the guard switched off, as old data would be)
alter table public.campus_media disable trigger campus_media_guard;
insert into public.campus_media (tenant_id, storage_key, contains_students, parental_consent_verified, consent_verified_by, consent_verified_at, is_public, album, sort_order)
  values (:A, :'pa' || '/public/old-students.jpg', true, true, :PR, now(), false, 'Events', 1) returning id as l1 \gset
insert into public.campus_media (tenant_id, storage_key, contains_students, is_public, album, sort_order) values (:A, :'pa' || '/public/old-lab.jpg', false, true, 'Campus', 2) returning id as l2 \gset
insert into public.campus_media (tenant_id, storage_key, contains_students, is_public, album, sort_order) values (:A, :'pa' || '/public/old-lib.jpg', false, true, 'Campus', 3) returning id as l3 \gset
alter table public.campus_media enable trigger campus_media_guard;
select pg_temp.ok('existing gallery is NOT grandfathered: nothing legacy is served before review', (select count(*) = 0 from public.site_public_gallery(:A)));
select pg_temp.ok('the old consent flag is not proof (legacy student row never served even if it were public)', (select count(*) = 0 from public.site_public_gallery(:A) where id = :'l1'));
select pg_temp.fails('teacher cannot see the legacy report', format('select public.site_media_legacy_report(%L,%L)', :TE, :A), '42501');
select pg_temp.fails('editor cannot see the legacy report', format('select public.site_media_legacy_report(%L,%L)', :ED, :A), '42501');
select pg_temp.fails('another school principal cannot classify our rows', format('select public.site_media_legacy_classify(%L,%L,array[%L]::uuid[])', :PB, :A, :'l2'), '42501');
select pg_temp.ok('principal sees an honest report', (select (r->>'legacy_rows')::int = 4 and (r->>'unreviewed')::int = 4 and (r->>'student_rows')::int = 2 and (r->>'public_object_exposed')::int = 4 from (select public.site_media_legacy_report(:PR, :A) r) x));
select pg_temp.fails('a row marked as showing students cannot be classified as no-students', format('select public.site_media_legacy_classify(%L,%L,array[%L]::uuid[])', :PR, :A, :'l1'), '55000');
select pg_temp.fails('editor cannot classify', format('select public.site_media_legacy_classify(%L,%L,array[%L]::uuid[])', :ED, :A, :'l2'), '42501');
select pg_temp.ok('principal classifies one non-student row', public.site_media_legacy_classify(:PR, :A, array[:'l2']::uuid[]) = 1);
select pg_temp.ok('classification does not touch consent', (select not parental_consent_verified and classified_by is not null from public.campus_media where id = :'l2'));
select pg_temp.ok('non-sensitive legacy gallery works once reviewed (one row served, the others not)', (select count(*) = 1 and min(id::text) = :'l2' from public.site_public_gallery(:A)));
select pg_temp.fails('a reviewed row cannot be reset to unreviewed', format($q$update public.campus_media set legacy_state = 'legacy_unreviewed' where id = %L$q$, :'l2'), '55000');

-- 3. the lifecycle path: private upload -> approval -> copy -> gallery row
select public.site_asset_register(:ED, :A, 'gallery', 'lab.jpg', 'image/jpeg', 4000, pg_temp.key('61000000-0000-0000-0000-00000000000a','private'), false, 'Lab') as n1 \gset
select public.site_asset_complete(:ED, :A, :'n1', true, 4000, repeat('1', 64), 800, 600);
select pg_temp.fails('the old signature (caller-asserted consent) no longer exists', format($q$select public.school_add_media(%L,%L,%L,null,null,null,false,true,true)$q$, :ED, :A, :'pa' || '/public/z.jpg'), '42883');
select pg_temp.fails('a raw storage key is not accepted any more (needs an asset id)', format($q$select public.school_add_media(%L,%L,%L,null,null,null,true)$q$, :ED, :A, gen_random_uuid()), 'P0404');
select pg_temp.fails('teacher cannot add gallery items', format($q$select public.school_add_media(%L,%L,%L,'Campus','c','a',false)$q$, :TE, :A, :'n1'), '42501');
select public.school_add_media(:ED, :A, :'n1', 'Campus', 'Lab', 'Science lab', false) as m1 \gset
select pg_temp.ok('gallery item starts private, linked to the asset', (select not is_public and legacy_state = 'linked_asset' and asset_id = :'n1' and storage_key like '%/private/%' from public.campus_media where id = :'m1'));
select pg_temp.fails('cannot publish a gallery item whose asset is not approved (update)', format($q$select public.school_update_media(%L,%L,%L,'Campus','Lab','Science lab',true,0)$q$, :ED, :A, :'m1'), '55000');
select pg_temp.fails('cannot publish a gallery item whose asset is not approved (direct update)', format('update public.campus_media set is_public = true where id = %L', :'m1'), '55000');
select pg_temp.ok('nothing served before approval', (select count(*) = 0 from public.site_public_gallery(:A) where id = :'m1'));
select public.site_asset_submit(:ED, :A, :'n1');
select pg_temp.fails('submitted but not approved: still cannot publish', format($q$select public.school_update_media(%L,%L,%L,'Campus','Lab','Science lab',true,0)$q$, :ED, :A, :'m1'), '55000');
select public.site_asset_approve(:PR, :A, :'n1');
select pg_temp.fails('approved but the public copy does not exist yet: still cannot publish', format($q$select public.school_update_media(%L,%L,%L,'Campus','Lab','Science lab',true,0)$q$, :ED, :A, :'m1'), '55000');
select public.site_asset_mark_public_ready(:A, :'n1');
select public.school_update_media(:ED, :A, :'m1', 'Campus', 'Lab', 'Science lab', true, 5);
select pg_temp.ok('public access after approval and copy: row served from the asset public key', (select count(*) = 1 and bool_and(source = 'asset' and public_key = (select public_key from public.site_assets where id = :'n1') and public_key like '%/public/%') from public.site_public_gallery(:A) where id = :'m1'));
select pg_temp.fails('the link to the asset cannot be changed', format($q$update public.campus_media set asset_id = null where id = %L$q$, :'m1'), '55000');
select pg_temp.fails('one gallery item per asset', format($q$select public.school_add_media(%L,%L,%L,'x','x','x',false)$q$, :ED, :A, :'n1'), '23505');

-- 4. consent: students shown
select public.site_asset_register(:ED, :A, 'event', 'sports.jpg', 'image/jpeg', 4000, pg_temp.key('61000000-0000-0000-0000-00000000000a','private'), true, 'Sports') as n2 \gset
select public.site_asset_complete(:ED, :A, :'n2', true, 4000, repeat('2', 64), 800, 600);
select public.school_add_media(:ED, :A, :'n2', 'Events', 'Sports day', 'Sports day', false) as m2 \gset
select pg_temp.ok('student media derives its flags from the asset, not the caller', (select contains_students and not parental_consent_verified from public.campus_media where id = :'m2'));
select public.site_asset_submit(:ED, :A, :'n2');
select pg_temp.fails('consent missing: the principal cannot approve student media', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'n2'), '55000');
select public.site_asset_set_consent(:A, :'n2', 'source_unavailable', null);
select pg_temp.fails('consent source unavailable: fails closed', format('select public.site_asset_approve(%L,%L,%L)', :PR, :A, :'n2'), '55000');
select pg_temp.fails('and the gallery row cannot be published either', format($q$select public.school_update_media(%L,%L,%L,'Events','x','x',true,0)$q$, :ED, :A, :'m2'), '55000');
select pg_temp.fails('a direct write cannot self-attest consent on a linked row (value is re-derived)', format($q$update public.campus_media set parental_consent_verified = true, consent_verified_at = now(), is_public = true where id = %L$q$, :'m2'), '55000');
select pg_temp.ok('the self-attestation attempt changed nothing', (select not parental_consent_verified and not is_public from public.campus_media where id = :'m2'));
select public.site_asset_set_consent(:A, :'n2', 'verified', 'consent-2026-0100');
select public.site_asset_approve(:PR, :A, :'n2');
select public.site_asset_mark_public_ready(:A, :'n2');
select public.school_update_media(:ED, :A, :'m2', 'Events', 'Sports day', 'Sports day', true, 6);
select pg_temp.ok('verified consent from the consent source: student gallery row served', (select parental_consent_verified and consent_ref = 'consent-2026-0100' and consent_verified_by is null from public.campus_media where id = :'m2') and (select count(*) = 1 from public.site_public_gallery(:A) where id = :'m2'));

-- 5. consent withdrawal revokes the gallery row in the same transaction, and a stale edit cannot bring it back
select public.site_asset_consent_withdrawn(:A, 'consent-2026-0100') as cw \gset
select pg_temp.ok('withdrawal took the gallery row down', :'cw'::int = 1 and (select not is_public and not parental_consent_verified from public.campus_media where id = :'m2') and (select count(*) = 0 from public.site_public_gallery(:A) where id = :'m2'));
select pg_temp.ok('and asked the server to refresh the public pages, once', (select count(*) = 1 from public.domain_events where event_type = 'website.gallery.changed' and payload->>'asset_id' = :'n2'));
select pg_temp.fails('a stale save (is_public true) cannot restore the withdrawn photo', format($q$select public.school_update_media(%L,%L,%L,'Events','Sports day','Sports day',true,6)$q$, :ED, :A, :'m2'), '55000');
select pg_temp.fails('nor a direct update', format('update public.campus_media set is_public = true where id = %L', :'m2'), '55000');

-- 6. withdrawing the asset itself, and deleting it
select public.site_asset_withdraw(:PR, :A, :'n1', 'wrong photo');
select pg_temp.ok('asset withdrawal removes the gallery row from the public list', (select not is_public from public.campus_media where id = :'m1') and (select count(*) = 0 from public.site_public_gallery(:A) where id = :'m1'));
select pg_temp.fails('and it cannot be restored with a stale edit', format($q$select public.school_update_media(%L,%L,%L,'Campus','Lab','Science lab',true,5)$q$, :ED, :A, :'m1'), '55000');
select pg_temp.ok('nothing served for the withdrawn asset', (select count(*) = 0 from public.site_public_gallery(:A) where id = :'m1'));

-- 7. a re-approved asset can be published again, only through the lifecycle
select pg_temp.public_asset(:ED, :PR, :A, false, null) as n3 \gset
select public.school_add_media(:ED, :A, :'n3', 'Campus', 'Library', 'Library', true) as m3 \gset
select pg_temp.ok('adding with "public" works only because the asset is already approved', (select count(*) = 1 from public.site_public_gallery(:A) where id = :'m3'));

-- 8. cross-school
select pg_temp.fails('another school cannot link our asset', format($q$select public.hq_add_media(%L,%L,%L,'x','x','x',false)$q$, :PB, :B, :'n3'), '42501');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('61000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000003a2','admin_staff','active') on conflict do nothing;
select pg_temp.fails('an editor of two schools cannot link school A asset into school B gallery', format($q$select public.school_add_media(%L,%L,%L,'x','x','x',false)$q$, :ED, :B, :'n3'), 'P0404');
select pg_temp.ok('school B gallery shows nothing of school A', (select count(*) = 0 from public.site_public_gallery(:B)));
select pg_temp.fails('school B principal cannot secure school A rows', format('select public.site_media_legacy_secure(%L,%L,array[%L]::uuid[])', :PB, :A, :'l3'), '42501');

-- 9. securing legacy public objects
select pg_temp.fails('editor cannot secure', format('select public.site_media_legacy_secure(%L,%L,array[%L]::uuid[])', :ED, :A, :'l3'), '42501');
select pg_temp.ok('principal secures the remaining legacy rows', (select (public.site_media_legacy_secure(:PR, :A, array[:'l1', :'l2', :'l3']::uuid[]) ->> 'secured')::int = 3));
select pg_temp.ok('they are no longer public or served, and nothing was deleted', (select count(*) = 3 and bool_and(not is_public and legacy_state = 'secured' and secured_at is not null) from public.campus_media where id in (:'l1', :'l2', :'l3')) and (select count(*) = 0 from public.site_public_gallery(:A) where source = 'legacy'));
select pg_temp.ok('the storage move was requested once, with only this school''s public keys', (select count(*) = 1 and bool_and((select bool_and(k like 'tenants/61000000-0000-0000-0000-00000000000a/public/%') from jsonb_array_elements_text(payload->'public_keys') k)) from public.domain_events where event_type = 'website.media.legacy_secure_requested'));
select pg_temp.ok('securing again is a no-op', (select (public.site_media_legacy_secure(:PR, :A, array[:'l1', :'l2', :'l3']::uuid[]) ->> 'secured')::int = 0) and (select count(*) = 1 from public.domain_events where event_type = 'website.media.legacy_secure_requested'));
select pg_temp.fails('a secured row cannot be made public again', format('update public.campus_media set is_public = true where id = %L', :'l3'), '55000');
select pg_temp.fails('nor un-secured', format($q$update public.campus_media set legacy_state = 'classified_no_students', classified_by = %L, classified_at = now() where id = %L$q$, :PR, :'l3'), '55000');

-- 10. privileges
set role anon;
select pg_temp.fails('anon cannot read the public gallery function', format('select * from public.site_public_gallery(%L)', :A), '42501');
reset role;
set role authenticated;
select pg_temp.fails('authenticated cannot call the gallery writers', format($q$select public.school_add_media(%L,%L,%L,'x','x','x',false)$q$, :ED, :A, :'n3'), '42501');
select pg_temp.fails('authenticated cannot call the legacy secure function', format('select public.site_media_legacy_secure(%L,%L,array[%L]::uuid[])', :PR, :A, :'l3'), '42501');
reset role;

-- 11. audit history is kept
select pg_temp.ok('audit trail exists for add, update, classify and secure', (select count(distinct action) >= 4 from public.dpdp_audit_logs where tenant_id = :A and action in ('site.media_add', 'site.media_update', 'site.media_legacy_classified', 'site.media_legacy_secured')));
-- 12. the logo can only be an approved image asset's reviewed public copy
select public.site_asset_register(:ED, :A, 'school_logo', 'logo.png', 'image/png', 4000, pg_temp.key('61000000-0000-0000-0000-00000000000a', 'private'), false, 'Logo') as lg \gset
select pg_temp.fails('a hand-written public key cannot become the logo', format('select public.school_set_logo(%L,%L,%L)', :ED, :A, pg_temp.key('61000000-0000-0000-0000-00000000000a', 'public')), '55000');
select pg_temp.fails('a legacy public key of the school cannot become the logo', format('select public.school_set_logo(%L,%L,(select storage_key from public.campus_media where tenant_id = %L limit 1))', :ED, :A, :A), '55000');
select pg_temp.fails('the private object of an unapproved logo cannot be used', format('select public.school_set_logo(%L,%L,(select storage_key from public.site_assets where id = %L))', :ED, :A, :'lg'), '22023');
select public.site_asset_complete(:ED, :A, :'lg', true, 4000, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 400, 400);
select public.site_asset_submit(:ED, :A, :'lg');
select public.site_asset_approve(:PR, :A, :'lg');
select public.site_asset_mark_public_ready(:A, :'lg');
select public_key as lgk from public.site_assets where id = :'lg' \gset
select public.school_set_logo(:ED, :A, :'lgk');
select pg_temp.ok('an approved, copied logo asset can be the logo', (select brand_config ->> 'logo' = :'lgk' from public.tenants where id = :A));
select pg_temp.fails('another school cannot use that logo key', format('select public.school_set_logo(%L,%L,%L)', :PB, :B, :'lgk'), '22023');

-- 13. declaring that a photo shows students (replaces the old checkbox)
select public.site_asset_register(:ED, :A, 'gallery', 'g.jpg', 'image/jpeg', 4000, pg_temp.key('61000000-0000-0000-0000-00000000000a', 'private'), false, 'Photo') as dg \gset
select pg_temp.fails('a teacher cannot declare', format('select public.site_asset_declare_students(%L,%L,%L,true)', :TE, :A, :'dg'), '42501');
select public.site_asset_declare_students(:ED, :A, :'dg', true);
select pg_temp.ok('an editor can declare students shown, which puts the asset behind the consent gate', (select contains_students and consent_state in ('missing', 'source_unavailable') from public.site_assets where id = :'dg'));
select pg_temp.fails('an editor cannot declare "no students"', format('select public.site_asset_declare_students(%L,%L,%L,false)', :ED, :A, :'dg'), '42501');
select public.site_asset_declare_students(:PR, :A, :'dg', false);
select pg_temp.ok('a principal can confirm no students', (select not contains_students from public.site_assets where id = :'dg'));
select pg_temp.fails('another school cannot declare', format('select public.site_asset_declare_students(%L,%L,%L,true)', :PB, :B, :'dg'), 'P0404');
select 'ALL MEDIA CLOSURE DB TESTS PASSED' as result;
