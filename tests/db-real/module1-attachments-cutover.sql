-- Final batch 1: announcement attachments resolve only through approved assets; legacy public-file cutover workflow. Real PostgreSQL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;
create or replace function pg_temp.key(p_tenant text, p_vis text) returns text language sql as $$ select 'tenants/' || p_tenant || '/' || p_vis || '/' || gen_random_uuid()::text || '.pdf' $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000004a1'),('00000000-0000-0000-0000-0000000004a2'),('00000000-0000-0000-0000-0000000004b1');
insert into public.tenants (id, slug, board, name, status) values ('62000000-0000-0000-0000-00000000000a','ac-a','CBSE','Attach A','active'),('62000000-0000-0000-0000-00000000000b','ac-b','CBSE','Attach B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('62000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000004a1','principal','active'),
  ('62000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000004a2','admin_staff','active'),
  ('62000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000004b1','principal','active');
\set A '''62000000-0000-0000-0000-00000000000a'''
\set B '''62000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000004a1'''
\set ED '''00000000-0000-0000-0000-0000000004a2'''
\set PB '''00000000-0000-0000-0000-0000000004b1'''

create or replace function pg_temp.doc_asset(p_actor uuid, p_approver uuid, p_tenant uuid) returns uuid language plpgsql as $$
declare v uuid; begin
  v := public.site_asset_register(p_actor, p_tenant, 'circular_attachment', 'c.pdf', 'application/pdf', 4000, pg_temp.key(p_tenant::text, 'private'), false, null);
  perform public.site_asset_complete(p_actor, p_tenant, v, true, 4000, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), null, null);
  perform public.site_asset_submit(p_actor, p_tenant, v);
  perform public.site_asset_approve(p_approver, p_tenant, v);
  perform public.site_asset_mark_public_ready(p_tenant, v);
  return v; end $$;

-- 1. an approved, published asset resolves; typed keys and other schools' keys do not
select pg_temp.doc_asset(:ED, :PR, :A) as a1 \gset
select public_key as k1 from public.site_assets where id = :'a1' \gset
select pg_temp.doc_asset(:PB, :PB, :B) as b1 \gset
select public_key as kb from public.site_assets where id = :'b1' \gset
select pg_temp.ok('approved published asset resolves for its own school', (select count(*) from public.site_public_attachments(:A, array[:'k1']))::int = 1);
select pg_temp.ok('another school cannot resolve it', (select count(*) from public.site_public_attachments(:B, array[:'k1']))::int = 0);
select pg_temp.ok('a key typed into an announcement but not registered does not resolve',
  (select count(*) from public.site_public_attachments(:A, array['tenants/62000000-0000-0000-0000-00000000000a/public/00000000-0000-0000-0000-000000000001.pdf']))::int = 0);
select pg_temp.ok('a path-traversal key does not resolve', (select count(*) from public.site_public_attachments(:A, array['tenants/62000000-0000-0000-0000-00000000000a/public/../private/x.pdf']))::int = 0);
select pg_temp.ok('the other school''s key does not resolve here', (select count(*) from public.site_public_attachments(:A, array[:'kb']))::int = 0);
select pg_temp.ok('null and empty key lists resolve nothing', (select count(*) from public.site_public_attachments(:A, null))::int = 0 and (select count(*) from public.site_public_attachments(:A, array[]::text[]))::int = 0);

-- 2. an unapproved (private) asset never resolves, and its private key is not a public key anyway
select public.site_asset_register(:ED, :A, 'circular_attachment', 'd.pdf', 'application/pdf', 4000, pg_temp.key('62000000-0000-0000-0000-00000000000a', 'private'), false, null) as a2 \gset
select pg_temp.ok('a draft asset has no public key to resolve', (select count(*) from public.site_public_attachments(:A, (select array_agg(storage_key) from public.site_assets where id = :'a2')))::int = 0);

-- 3. withdrawal stops resolution at once and queues the purge and page refresh
select count(*) as ev0 from public.domain_events where tenant_id = :A and event_type = 'website.asset.withdrawn' \gset
select public.site_asset_withdraw(:PR, :A, :'a1', 'wrong circular');
select pg_temp.ok('withdrawn asset no longer resolves', (select count(*) from public.site_public_attachments(:A, array[:'k1']))::int = 0);
select pg_temp.ok('withdrawal queued the storage purge event', (select count(*) from public.domain_events where tenant_id = :A and event_type = 'website.asset.withdrawn')::int = :ev0 + 1);

-- 4. a withdrawn asset's old key is not revived by re-listing it in an announcement
select pg_temp.ok('old key stays unresolved after withdrawal even if still listed', (select count(*) from public.site_public_attachments(:A, array[:'k1', :'k1']))::int = 0);

-- 5. direct execution is not available to ordinary roles
set role anon;
select pg_temp.fails('anon cannot call the resolver', format('select * from public.site_public_attachments(%L, array[''x''])', :A), '42501');
reset role;

-- 6. legacy cutover: inventory only lists ungoverned public objects of that school
insert into public.school_announcements (tenant_id, title, body, status, audience_roles, attachments_json) values
  (:A, 'Old circular', 'b', 'published', array['public'], jsonb_build_array(
     jsonb_build_object('name','legacy','storage_key','tenants/62000000-0000-0000-0000-00000000000a/public/legacy-1.pdf'),
     jsonb_build_object('name','traversal','storage_key','tenants/62000000-0000-0000-0000-00000000000a/public/../private/x.pdf'),
     jsonb_build_object('name','other school','storage_key','tenants/62000000-0000-0000-0000-00000000000b/public/legacy-2.pdf')));
insert into public.campus_media (tenant_id, storage_key, kind, album, caption, alt_text, is_public) values
  (:A, 'tenants/62000000-0000-0000-0000-00000000000a/public/legacy-photo.jpg', 'image', 'x', 'c', 'a', true);
select pg_temp.ok('inventory lists the legacy attachment and the legacy photo, and nothing foreign',
  (select jsonb_array_length(public.site_legacy_cutover_inventory(:PR, :A) -> 'announcements')) = 1
  and (select jsonb_array_length(public.site_legacy_cutover_inventory(:PR, :A) -> 'media')) = 1);
select pg_temp.fails('editor (not principal) cannot read the inventory', format('select public.site_legacy_cutover_inventory(%L,%L)', :ED, :A), '42501');
select pg_temp.fails('another school''s principal cannot plan this school''s cutover', format('select public.site_legacy_cutover_plan(%L,%L)', :PB, :A), '42501');

select public.site_legacy_cutover_plan(:PR, :A) as run \gset
select pg_temp.ok('plan is recorded with the two planned keys', (select object_count from public.site_legacy_cutovers where id = :'run') = 2);
select pg_temp.fails('a second open run is refused', format('select public.site_legacy_cutover_plan(%L,%L)', :PR, :A), '55000');
select pg_temp.fails('editor cannot execute', format('select public.site_legacy_cutover_execute(%L,%L,%L)', :ED, :A, :'run'), '42501');
select pg_temp.fails('execute for the wrong school finds no run', format('select public.site_legacy_cutover_execute(%L,%L,%L)', :PB, :B, :'run'), 'P0404');

-- a legacy file arriving after the plan is not part of this run
insert into public.campus_media (tenant_id, storage_key, kind, album, caption, alt_text, is_public) values
  (:A, 'tenants/62000000-0000-0000-0000-00000000000a/public/legacy-late.jpg', 'image', 'x', 'c', 'a', true);

select public.site_legacy_cutover_execute(:PR, :A, :'run') as moved \gset
select pg_temp.ok('execute moves exactly the planned objects', :moved = 2);
select pg_temp.ok('the planned photo is secured and not served', (select legacy_state = 'secured' and not is_public from public.campus_media where storage_key like '%legacy-photo.jpg'));
select pg_temp.ok('the late photo is untouched by this run', (select legacy_state = 'legacy_unreviewed' from public.campus_media where storage_key like '%legacy-late.jpg'));
select pg_temp.ok('execute queued one storage event with the keys', (select count(*) from public.domain_events where tenant_id = :A and event_type = 'website.legacy.cutover_requested')::int = 1);
select pg_temp.ok('execute is audited', (select count(*) from public.dpdp_audit_logs where tenant_id = :A and action = 'site.legacy_cutover_executed')::int = 1);
select pg_temp.fails('execute cannot be repeated', format('select public.site_legacy_cutover_execute(%L,%L,%L)', :PR, :A, :'run'), '55000');

-- completion: failures keep the run executing; success verifies; repeat is safe
select pg_temp.ok('completion with failures keeps the run executing', public.site_legacy_cutover_complete(:A, :'run', array['tenants/x/public/f.pdf']) = 'executing');
select pg_temp.ok('completion with no failures verifies', public.site_legacy_cutover_complete(:A, :'run', array[]::text[]) = 'verified');
select pg_temp.ok('completion is repeat-safe', public.site_legacy_cutover_complete(:A, :'run', array[]::text[]) = 'verified');
select pg_temp.ok('verified is audited', (select count(*) from public.dpdp_audit_logs where tenant_id = :A and action = 'site.legacy_cutover_verified')::int = 1);

-- rollback: needs a reason and an acknowledgement, never re-publishes anything
select pg_temp.fails('rollback without acknowledgement is refused', format('select public.site_legacy_cutover_rollback(%L,%L,%L,%L,false)', :PR, :A, :'run', 'broke links'), '22023');
select pg_temp.fails('editor cannot roll back', format('select public.site_legacy_cutover_rollback(%L,%L,%L,%L,true)', :ED, :A, :'run', 'broke links'), '42501');
select public.site_legacy_cutover_rollback(:PR, :A, :'run', 'broke links', true);
select pg_temp.ok('rollback queued the restore event', (select count(*) from public.domain_events where tenant_id = :A and event_type = 'website.legacy.rollback_requested')::int = 1);
select pg_temp.ok('rollback does not make the photo public or consent-verified again',
  (select legacy_state = 'secured' and not is_public and not parental_consent_verified from public.campus_media where storage_key like '%legacy-photo.jpg'));
select pg_temp.ok('the legacy attachment is still not served after rollback',
  (select count(*) from public.site_public_attachments(:A, array['tenants/62000000-0000-0000-0000-00000000000a/public/legacy-1.pdf']))::int = 0);
select pg_temp.fails('rolled back run cannot be rolled back twice', format('select public.site_legacy_cutover_rollback(%L,%L,%L,%L,true)', :PR, :A, :'run', 'again'), '55000');
select pg_temp.ok('status reports the run history', (select jsonb_array_length(public.site_legacy_cutover_status(:PR, :A) -> 'runs')) = 1);

-- a new run for the late photo is allowed once the first is closed; cancel works before execution
select public.site_legacy_cutover_plan(:PR, :A) as run2 \gset
select public.site_legacy_cutover_cancel(:PR, :A, :'run2');
select pg_temp.ok('a planned run can be cancelled and then nothing moves', (select state from public.site_legacy_cutovers where id = :'run2') = 'cancelled');

-- RLS is forced and closed to ordinary roles
select pg_temp.ok('cutover table has forced RLS', (select relforcerowsecurity from pg_class where oid = 'public.site_legacy_cutovers'::regclass));
set role authenticated;
select pg_temp.fails('authenticated cannot read the table', 'select * from public.site_legacy_cutovers', '42501');
reset role;

select 'ALL ATTACHMENT AND CUTOVER DB TESTS PASSED' as result;
