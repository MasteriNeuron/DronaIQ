-- Real-PostgreSQL tests for Module 1 (migration 063). Run: bash tests/db-real/run.sh   Every check prints PASS or aborts with FAIL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

-- fixtures: two schools, principal + editor + other school's principal
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000a3');
insert into public.tenants (id, slug, board, name, status) values
  ('10000000-0000-0000-0000-00000000000a','school-a','CBSE','School A','active'),('10000000-0000-0000-0000-00000000000b','school-b','CBSE','School B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('10000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000000a1','principal','active'),
  ('10000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000000a2','admin_staff','active'),
  ('10000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000000a3','teacher','active'),
  ('10000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000000b1','principal','active');
insert into public.site_pages (id, tenant_id, slug, title, status) values
  ('20000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-00000000000a','','Home','published'),
  ('20000000-0000-0000-0000-0000000000a2','10000000-0000-0000-0000-00000000000a','fees','Fees','draft'),
  ('20000000-0000-0000-0000-0000000000a3','10000000-0000-0000-0000-00000000000a','about','About','draft'),
  ('20000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','','Home','published');
insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier) values ('10000000-0000-0000-0000-00000000000a','admission_crm',true,'pro') on conflict do nothing;

\set A '''10000000-0000-0000-0000-00000000000a'''
\set B '''10000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000000a1'''
\set ED '''00000000-0000-0000-0000-0000000000a2'''
\set TE '''00000000-0000-0000-0000-0000000000a3'''
\set PB '''00000000-0000-0000-0000-0000000000b1'''
\set ABOUT '''20000000-0000-0000-0000-0000000000a3'''
\set FEES '''20000000-0000-0000-0000-0000000000a2'''

-- 1. content validation and authorization
select pg_temp.fails('teacher cannot create revisions', format('select public.site_revision_create(%L,%L,%L,''en'',''X'',''{}'',''[]'')', :TE, :A, :ABOUT), '42501');
select pg_temp.fails('other school principal cannot touch School A page', format('select public.site_revision_create(%L,%L,%L,''en'',''X'',''{}'',''[]'')', :PB, :A, :ABOUT), '42501');
select pg_temp.fails('unknown block type rejected', format($q$select public.site_revision_create(%L,%L,%L,'en','X','{}','[{"block_type":"evil","content":{}}]')$q$, :ED, :A, :ABOUT), '22023');
select pg_temp.fails('script in content rejected', format($q$select public.site_revision_create(%L,%L,%L,'en','X','{}','[{"block_type":"hero","content":{"t":"<script>alert(1)</script>"}}]')$q$, :ED, :A, :ABOUT), '22023');
select pg_temp.fails('javascript: url rejected', format($q$select public.site_revision_create(%L,%L,%L,'en','X','{}','[{"block_type":"hero","content":{"u":"javascript:alert(1)"}}]')$q$, :ED, :A, :ABOUT), '22023');
select pg_temp.fails('page of another tenant not found', format($q$select public.site_revision_create(%L,%L,'20000000-0000-0000-0000-00000000000b','en','X','{}','[]')$q$, :ED, :A), 'P0404');

-- 2. draft, revision numbering, optimistic concurrency
select public.site_revision_create(:ED, :A, :ABOUT, 'en', 'About us', '{}', '[{"block_type":"hero","content":{"headline":"Welcome"}}]') as r1 \gset
select pg_temp.ok('first revision is no 1 draft', (select revision_no = 1 and state = 'draft' from public.site_page_revisions where id = :'r1'));
select pg_temp.fails('stale base revision refused', format($q$select public.site_revision_create(%L,%L,%L,'en','X','{}','[]','99999999-0000-0000-0000-000000000000')$q$, :ED, :A, :ABOUT), 'P0409');
select public.site_revision_create(:ED, :A, :ABOUT, 'en', 'About us v2', '{}', '[{"block_type":"hero","content":{"headline":"Hello"}}]', :'r1') as r2 \gset
select pg_temp.ok('second revision numbered 2', (select revision_no = 2 from public.site_page_revisions where id = :'r2'));

-- 3. tenant without workflow publishes directly; public sees complete page; old live content replaced atomically
select public.site_revision_publish(:ED, :A, :'r2') ;
select pg_temp.ok('page now published with new block', (select count(*) = 1 from public.site_blocks where page_id = :ABOUT and content->>'headline' = 'Hello'));
select pg_temp.ok('public contract returns published revision', (select public.site_public_page(:A, 'about', 'en') ->> 'title' = 'About us v2'));
select pg_temp.ok('publish emitted event once', (select count(*) = 1 from public.domain_events where event_type = 'website.page.published' and payload->>'revision_id' = :'r2'));
select pg_temp.fails('published revision content is immutable', format('update public.site_page_revisions set title = ''hack'' where id = %L', :'r2'), '55000');
select pg_temp.fails('published revision cannot be deleted', format('delete from public.site_page_revisions where id = %L', :'r2'), '55000');
select pg_temp.fails('draft r1 can no longer be republished over newer? (allowed) - cross tenant publish denied', format('select public.site_revision_publish(%L,%L,%L)', :PB, :A, :'r1'), '42501');

-- 4. second publish supersedes first; only one published per page+locale
select public.site_revision_create(:ED, :A, :ABOUT, 'en', 'About us v3', '{}', '[{"block_type":"hero","content":{"headline":"Third"}}]', :'r2') as r3 \gset
select public.site_revision_publish(:ED, :A, :'r3');
select pg_temp.ok('previous revision superseded', (select state = 'superseded' from public.site_page_revisions where id = :'r2'));
select pg_temp.ok('exactly one published revision', (select count(*) = 1 from public.site_page_revisions where page_id = :ABOUT and state = 'published'));

-- 5. rollback creates a new revision, history preserved
select public.site_page_rollback(:PR, :A, :ABOUT, 'en', :'r2', 'wrong text published') as r4 \gset
select pg_temp.ok('rollback restores old content', (select content->>'headline' = 'Hello' from public.site_blocks where page_id = :ABOUT));
select pg_temp.ok('rollback is a new revision', (select revision_no = 4 and state = 'published' from public.site_page_revisions where id = :'r4'));
select pg_temp.fails('editor cannot roll back', format('select public.site_page_rollback(%L,%L,%L,''en'',%L,''because'')', :ED, :A, :ABOUT, :'r3'), '42501');

-- 6. approval workflow enforced for the school; fees page needs approval and separation of duties
select public.site_set_workflow(:PR, :A, true);
select pg_temp.fails('editor cannot enable workflow', format('select public.site_set_workflow(%L,%L,true)', :ED, :A), '42501');
select pg_temp.fails('direct block write refused when enforced', format('insert into public.site_blocks (tenant_id, page_id, block_type, content) values (%L,%L,''hero'',''{}'')', :A, :ABOUT), '42501');
select public.site_revision_create(:ED, :A, :FEES, 'en', 'Fees', '{}', '[{"block_type":"admissions","content":{"fee":"as notified"}}]') as f1 \gset
select pg_temp.fails('fees page cannot publish without approval', format('select public.site_revision_publish(%L,%L,%L)', :ED, :A, :'f1'), '42501');
select public.site_revision_submit(:ED, :A, :'f1');
select pg_temp.fails('editor cannot approve', format('select public.site_revision_decide(%L,%L,%L,''approve'')', :ED, :A, :'f1'), '42501');
select pg_temp.fails('reject needs reason', format('select public.site_revision_decide(%L,%L,%L,''reject'')', :PR, :A, :'f1'), '22023');
select public.site_revision_claim(:PR, :A, :'f1');
select public.site_revision_decide(:PR, :A, :'f1', 'changes', 'please add the late fee rule');
select pg_temp.ok('changes requested state', (select state = 'changes_requested' from public.site_page_revisions where id = :'f1'));
select public.site_revision_submit(:ED, :A, :'f1');
select public.site_revision_decide(:PR, :A, :'f1', 'approve');
select pg_temp.ok('approved by someone other than submitter', (select state = 'approved' and not self_approved from public.site_page_revisions where id = :'f1'));
select public.site_revision_publish(:ED, :A, :'f1');
select pg_temp.ok('fees page live after approval', (select status = 'published' from public.site_pages where id = :FEES));
-- sole-approver exception and separation of duties
select public.site_revision_create(:PR, :A, :FEES, 'en', 'Fees 2', '{}', '[{"block_type":"admissions","content":{"fee":"x"}}]', (select id from public.site_page_revisions where page_id = :FEES order by revision_no desc limit 1)) as f2 \gset
select public.site_revision_submit(:PR, :A, :'f2');
select public.site_revision_decide(:PR, :A, :'f2', 'approve');
select pg_temp.ok('sole principal may self-approve and it is recorded', (select self_approved from public.site_page_revisions where id = :'f2'));
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a9');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values (:A, '00000000-0000-0000-0000-0000000000a9', 'principal', 'active');
select public.site_revision_create(:PR, :A, :FEES, 'en', 'Fees 3', '{}', '[{"block_type":"admissions","content":{"fee":"y"}}]', :'f2') as f3 \gset
select public.site_revision_submit(:PR, :A, :'f3');
select pg_temp.fails('with two principals the submitter cannot approve', format('select public.site_revision_decide(%L,%L,%L,''approve'')', :PR, :A, :'f3'), '42501');
-- emergency publish
select pg_temp.fails('emergency publish needs a reason', format('select public.site_revision_publish(%L,%L,%L,true,''short'')', :PR, :A, :'f3'), '22023');
select pg_temp.fails('editor cannot emergency publish', format('select public.site_revision_publish(%L,%L,%L,true,''long enough reason here'')', :ED, :A, :'f3'), '42501');
select public.site_revision_publish(:PR, :A, :'f3', true, 'wrong fee published, correcting now');
select pg_temp.ok('emergency publish flagged and audited', (select emergency from public.site_page_revisions where id = :'f3') and exists (select 1 from public.site_publication_history where revision_id = :'f3' and action = 'emergency_publish'));

-- 7. history is append-only and complete
select pg_temp.fails('history cannot be edited', 'update public.site_publication_history set reason = ''x''', '42501');
select pg_temp.ok('history recorded submit and approve', (select count(*) >= 4 from public.site_publication_history where revision_id = :'f1'));

-- 8. scheduling: due revision publishes once, twice-run is a no-op; expiry unpublishes
select public.site_set_workflow(:PR, :A, false);
select public.site_revision_create(:ED, :A, :ABOUT, 'en', 'Scheduled', '{}', '[{"block_type":"hero","content":{"headline":"Scheduled"}}]') as s1 \gset
select pg_temp.fails('schedule in the past refused', format('select public.site_revision_schedule(%L,%L,%L,now() - interval ''1 hour'')', :ED, :A, :'s1'), '22023');
select public.site_revision_schedule(:ED, :A, :'s1', now() + interval '1 hour', now() + interval '2 hours');
select pg_temp.ok('not published before its time', (select public.site_run_scheduled() ->> 'published' = '0'));
update public.site_page_revisions set scheduled_publish_at = now() - interval '2 minutes', scheduled_unpublish_at = now() + interval '1 hour' where id = :'s1';
select pg_temp.ok('due revision publishes', (select public.site_run_scheduled() ->> 'published' = '1'));
select pg_temp.ok('second run does nothing', (select public.site_run_scheduled() ->> 'published' = '0'));
select pg_temp.ok('scheduled content is live', (select content->>'headline' = 'Scheduled' from public.site_blocks where page_id = :ABOUT));
update public.site_page_revisions set scheduled_unpublish_at = now() - interval '1 minute' where id = :'s1';
select pg_temp.ok('expiry unpublishes', (select public.site_run_scheduled() ->> 'expired' = '1'));
select pg_temp.ok('expiry repeated is idempotent', (select public.site_run_scheduled() ->> 'expired' = '0'));
select pg_temp.ok('expired page not public', (select public.site_public_page(:A, 'about', 'en') is null));
select pg_temp.ok('expired page absent from sitemap', (select count(*) = 0 from public.site_public_sitemap(:A) where slug = 'about'));
select pg_temp.ok('exactly one expiry event', (select count(*) = 1 from public.domain_events where event_type = 'website.page.expired' and payload->>'revision_id' = :'s1'));

-- 9. redirects
select public.site_page_rename_slug(:PR, :A, :ABOUT, 'about-us');
select pg_temp.ok('rename created a 301 from the old path', (select to_path = '/about-us' and status_code = 301 from public.site_public_redirect(:A, '/about')));
select pg_temp.fails('redirect chain rejected', format('select public.site_redirect_set(%L,%L,''/new'',''/about'')', :PR, :A), '23514');
select pg_temp.fails('redirect shadowing a published page rejected', format('select public.site_redirect_set(%L,%L,''/fees'',''/x'')', :PR, :A), '23514');
select pg_temp.fails('unsafe redirect target rejected', format('select public.site_redirect_set(%L,%L,''/z'',''javascript:alert(1)'')', :PR, :A), '23514');

-- 10. enquiry intake: receipt, idempotency, utm, tenant boundary, delivery tracking
select public.site_enquiry_receive(:A, 'key-aaaaaaaa-1', '{"parent_name":"Asha","phone":"+919876543210","child_name":"Ravi","class_applying":"3"}', '{"source":"google","campaign":"admissions26","junk":"x"}', 'admissions', 'example.com', true, 'v1', 'hash') as e1 \gset
select pg_temp.ok('first receipt queued', (:'e1'::jsonb ->> 'status' = 'queued') and not (:'e1'::jsonb ->> 'replayed')::boolean);
select public.site_enquiry_receive(:A, 'key-aaaaaaaa-1', '{"parent_name":"Asha","phone":"+919876543210","child_name":"Ravi","class_applying":"3"}', '{}', 'admissions', null, true, 'v1', 'hash') as e2 \gset
select pg_temp.ok('replay returns the same receipt', (:'e2'::jsonb ->> 'submission_id') = (:'e1'::jsonb ->> 'submission_id') and (:'e2'::jsonb ->> 'replayed')::boolean);
select pg_temp.ok('one event and one receipt only', (select count(*) = 1 from public.domain_events where event_type = 'admission.lead.created') and (select count(*) = 1 from public.site_form_submissions));
select pg_temp.ok('utm kept, unknown keys dropped', (select utm = '{"source":"google","campaign":"admissions26"}'::jsonb from public.site_form_submissions));
select pg_temp.fails('missing fields refused', format($q$select public.site_enquiry_receive(%L,'key-bbbbbbbb-2','{"phone":"1"}','{}',null,null,false,null,null)$q$, :A), '22023');
select pg_temp.fails('unknown school refused', $q$select public.site_enquiry_receive('99999999-0000-0000-0000-000000000000','key-cccccccc-3','{"parent_name":"a","phone":"1","child_name":"b","class_applying":"1"}','{}',null,null,false,null,null)$q$, 'P0404');
-- CRM capture is idempotent per event: two captures, one lead
select ev.id as evid from public.domain_events ev where ev.event_type = 'admission.lead.created' \gset
select count(*) from public.crm_capture_lead(:'evid') \gset
select count(*) from public.crm_capture_lead(:'evid') \gset
select pg_temp.ok('retries create exactly one lead', (select count(*) = 1 from public.admission_leads));
select public.site_enquiry_mark((:'e1'::jsonb ->> 'submission_id')::uuid, true, null, (select id from public.admission_leads limit 1));
select pg_temp.ok('receipt marked delivered with lead id', (select status = 'delivered' and lead_id is not null from public.site_form_submissions));
-- failure + recovery
select public.site_enquiry_receive(:A, 'key-dddddddd-4', '{"parent_name":"Meena","phone":"+919876500000","child_name":"Sia","class_applying":"2"}', '{}', null, null, true, 'v1', null) as e3 \gset
select public.site_enquiry_mark((:'e3'::jsonb ->> 'submission_id')::uuid, false, 'crm down');
update public.domain_events set status = 'dead_letter' where idempotency_key = 'admission.lead:key-dddddddd-4';
select pg_temp.ok('failed receipt visible', (select count(*) = 1 from public.site_form_submissions where status = 'failed'));
select public.site_enquiry_requeue_failed(:ED, :A) as requeued \gset
select pg_temp.ok('operator requeue re-arms the same event', :'requeued'::int = 1 and (select status = 'pending' from public.domain_events where idempotency_key = 'admission.lead:key-dddddddd-4') and (select status = 'queued' from public.site_form_submissions where idempotency_key = 'key-dddddddd-4'));

-- 11. RLS and privileges: anonymous and other schools see nothing; functions are server-only
set role anon;
select pg_temp.fails('anon cannot read revisions', 'select * from public.site_page_revisions', '42501');
select pg_temp.fails('anon cannot call public page function', format('select public.site_public_page(%L,''about'',''en'')', :A), '42501');
select pg_temp.fails('anon cannot submit through the function directly', format($q$select public.site_enquiry_receive(%L,'key-eeeeeeee-5','{}','{}',null,null,false,null,null)$q$, :A), '42501');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
select pg_temp.ok('other school principal sees none of School A revisions', (select count(*) = 0 from public.site_page_revisions where tenant_id = '10000000-0000-0000-0000-00000000000a'));
select pg_temp.fails('authenticated cannot call workflow functions', format('select public.site_run_scheduled()'), '42501');
select pg_temp.fails('authenticated cannot write receipts', format('insert into public.site_form_submissions (tenant_id, idempotency_key, payload_hash) values (%L,''k'',''h'')', :A), '42501');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
select pg_temp.ok('School A editor sees own revisions', (select count(*) > 0 from public.site_page_revisions));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', false);
select pg_temp.ok('teacher sees no revisions', (select count(*) = 0 from public.site_page_revisions));
reset role;
\echo ALL MODULE 1 DB TESTS PASSED
