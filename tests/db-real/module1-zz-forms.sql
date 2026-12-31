-- Final batch 2 (slice 2C): versioned forms, validation, consent records, attribution, abuse control, CRM hand-off recovery. Real PostgreSQL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000005a1'),('00000000-0000-0000-0000-0000000005a2'),('00000000-0000-0000-0000-0000000005b1');
insert into public.tenants (id, slug, board, name, status) values ('63000000-0000-0000-0000-00000000000a','fm-a','CBSE','Forms A','active'),('63000000-0000-0000-0000-00000000000b','fm-b','CBSE','Forms B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('63000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000005a1','principal','active'),
  ('63000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000005a2','admin_staff','active'),
  ('63000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000005b1','principal','active');
\set A '''63000000-0000-0000-0000-00000000000a'''
\set B '''63000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000005a1'''
\set ED '''00000000-0000-0000-0000-0000000005a2'''
\set PB '''00000000-0000-0000-0000-0000000005b1'''

\set SCHEMA '''{"fields":[{"key":"parent_name","label":"Parent name","type":"text","required":true,"max":80},{"key":"phone","label":"Mobile","type":"phone","required":true},{"key":"child_name","label":"Student name","type":"text","required":true},{"key":"class_applying","label":"Class","type":"select","required":true,"options":["Nursery","LKG","UKG","1","2"]},{"key":"email","label":"Email","type":"email","required":false},{"key":"visit_date","label":"Visit date","type":"date","required":false},{"key":"message","label":"Message","type":"textarea","required":false,"max":300}]}'''
\set CONSENTS '''[{"kind":"data_processing","required":true,"text":"I agree that the school may contact me about this admission enquiry."},{"kind":"marketing","required":false,"text":"I would like to receive news and events from the school."}]'''
\set GRANT '''[{"kind":"data_processing","granted":true},{"kind":"marketing","granted":false}]'''
\set NOGRANT '''[{"kind":"data_processing","granted":false}]'''

-- 1. authoring: editors draft, only the principal publishes; schools cannot touch each other
select public.site_form_save_draft(:ED, :A, 'open_day', 'Open day', 'admission_enquiry', :SCHEMA::jsonb, :CONSENTS::jsonb) as v1 \gset
select pg_temp.ok('an editor can save a draft', (select state from public.site_form_versions where id = :'v1') = 'draft');
select pg_temp.fails('an editor cannot publish', format('select public.site_form_publish(%L,%L,%L)', :ED, :A, :'v1'), '42501');
select pg_temp.fails('another school''s principal cannot publish this draft', format('select public.site_form_publish(%L,%L,%L)', :PB, :B, :'v1'), 'P0404');
select pg_temp.fails('a stranger cannot save a draft', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :PB, :A, 'x_form', 'X', 'admission_enquiry', :SCHEMA, :CONSENTS), '42501');
select pg_temp.fails('nothing is public before publication', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-draft-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1"}', :GRANT, '{}', '{}'), 'P0404');

-- 2. schema rules
select pg_temp.fails('a form without a phone field is refused', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :ED, :A, 'no_phone', 'N', 'admission_enquiry',
  '{"fields":[{"key":"parent_name","label":"P","type":"text","required":true},{"key":"child_name","label":"C","type":"text","required":true},{"key":"class_applying","label":"K","type":"text","required":true}]}', :CONSENTS), '22023');
select pg_temp.fails('duplicate field keys are refused', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :ED, :A, 'dup_keys', 'N', 'admission_enquiry',
  '{"fields":[{"key":"phone","label":"P","type":"phone","required":true},{"key":"phone","label":"P2","type":"phone","required":true}]}', :CONSENTS), '22023');
select pg_temp.fails('an invalid pattern is refused', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :ED, :A, 'bad_pat', 'N', 'admission_enquiry',
  '{"fields":[{"key":"parent_name","label":"P","type":"text","required":true,"pattern":"("},{"key":"phone","label":"P","type":"phone","required":true},{"key":"child_name","label":"C","type":"text","required":true},{"key":"class_applying","label":"K","type":"text","required":true}]}', :CONSENTS), '22023');
select pg_temp.fails('a consent set without a required data-processing statement is refused', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :ED, :A, 'no_consent', 'N', 'admission_enquiry', :SCHEMA,
  '[{"kind":"marketing","required":false,"text":"I would like to receive news and events from the school."}]'), '22023');
select pg_temp.fails('a one-option choice field is refused', format('select public.site_form_save_draft(%L,%L,%L,%L,%L,%L::jsonb,%L::jsonb)', :ED, :A, 'one_opt', 'N', 'admission_enquiry',
  '{"fields":[{"key":"parent_name","label":"P","type":"text","required":true},{"key":"phone","label":"P","type":"phone","required":true},{"key":"child_name","label":"C","type":"text","required":true},{"key":"class_applying","label":"K","type":"select","required":true,"options":["1"]}]}', :CONSENTS), '22023');

-- 3. publish: immutable versions, history
select public.site_form_publish(:PR, :A, :'v1') as ver \gset
select pg_temp.ok('the principal publishes version 1', :ver = 1 and (select state from public.site_form_versions where id = :'v1') = 'published' and (select schema_hash from public.site_form_versions where id = :'v1') is not null);
select pg_temp.fails('a published version cannot be edited', format('update public.site_form_versions set schema = %L::jsonb where id = %L', '{"fields":[]}', :'v1'), '55000');
select pg_temp.fails('a published version cannot be deleted', format('delete from public.site_form_versions where id = %L', :'v1'), '55000');
select pg_temp.ok('the public form shows consent wording versioned', (select public.site_public_form(:A, 'open_day') -> 'consents' -> 0 ->> 'version') = 'v1');
select pg_temp.ok('an unknown form key is not public', public.site_public_form(:A, 'nope_form') is null);
select pg_temp.ok('the built-in enquiry form exists for a school with no custom form', (public.site_public_form(:B, 'admission_enquiry') ->> 'builtin') = 'true');

-- 4. intake: validation
select public.site_form_receive(:A, 'open_day', 'idem-open-0001', '{"parent_name":"Asha","phone":"+919876543210","child_name":"Ravi","class_applying":"LKG","email":"a@example.org","visit_date":"2027-01-15"}', :GRANT::jsonb,
  '{"source":"google","medium":"cpc","campaign":"Winter-Open-Day"}', '{"landing_page":"admissions","click_id_kind":"gclid","entry_referrer_host":"www.google.com"}', 'admissions', 'www.google.com', 'ip-hash-1', false, 4000) as r1 \gset
select pg_temp.ok('a valid enquiry is queued', (:'r1'::jsonb ->> 'status') = 'queued' and (:'r1'::jsonb ->> 'form_version') = '1');
select (:'r1'::jsonb ->> 'submission_id')::uuid as s1 \gset
select pg_temp.ok('the receipt records form version, attribution and the answers', (select form_version = 1 and form_version_id = :'v1'::uuid and attribution ->> 'click_id_kind' = 'gclid' and utm ->> 'source' = 'google' from public.site_form_submissions where id = :'s1')
  and (select fields ->> 'class_applying' from public.site_form_submission_data where submission_id = :'s1') = 'LKG');
select pg_temp.ok('each consent decision is recorded against the wording version and hash',
  (select count(*) from public.site_form_consents where submission_id = :'s1') = 2
  and (select granted from public.site_form_consents where submission_id = :'s1' and kind = 'data_processing') is true
  and (select granted from public.site_form_consents where submission_id = :'s1' and kind = 'marketing') is false
  and (select count(*) from public.site_form_consents where submission_id = :'s1' and text_hash is not null and text_version = 'v1') = 2);
select pg_temp.ok('exactly one CRM event is queued with the submission and correlation id',
  (select count(*) from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-open-0001') = 1
  and (select payload ->> 'submission_id' from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-open-0001') = :'s1'
  and (select payload ->> 'class_applying' from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-open-0001') = 'LKG');
select pg_temp.ok('the same key again is a replay with no second event or receipt',
  (select public.site_form_receive(:A, 'open_day', 'idem-open-0001', '{"parent_name":"Asha","phone":"+919876543210","child_name":"Ravi","class_applying":"LKG"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-hash-1', false, 4000) ->> 'replayed') = 'true'
  and (select count(*) from public.site_form_submissions where tenant_id = :A and form_key = 'open_day' and status = 'queued') = 1);
select pg_temp.ok('the same answers under a new key within a day are the same enquiry',
  (select public.site_form_receive(:A, 'open_day', 'idem-open-0002', '{"parent_name":"Asha","phone":"+919876543210","child_name":"Ravi","class_applying":"LKG","email":"a@example.org","visit_date":"2027-01-15"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-hash-2', false, 4000) ->> 'replayed') = 'true'
  and (select count(*) from public.domain_events where tenant_id = :A and event_type = 'admission.lead.created') = 1);
select pg_temp.fails('a missing required field is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-miss-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('an unknown field is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-unk-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1","is_admin":"yes"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('a value outside the choices is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-opt-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"12"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('a bad phone number is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-ph-00001', '{"parent_name":"A","phone":"12345","child_name":"B","class_applying":"1"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('an impossible date is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-dt-00001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1","visit_date":"2027-02-31"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('an over-long message is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-long-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1","message":"' || repeat('x', 301) || '"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('a number where text is expected is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-num-0001', '{"parent_name":5,"phone":"9876543210","child_name":"B","class_applying":"1"}', :GRANT, '{}', '{}'), '22023');
select pg_temp.fails('refusing the required consent is refused', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-cns-0001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1"}', :NOGRANT, '{}', '{}'), '22023');
select pg_temp.ok('a refused submission left no receipt, answers, consents or event', (select count(*) from public.site_form_submissions where tenant_id = :A and idempotency_key in ('idem-miss-0001','idem-unk-0001','idem-cns-0001')) = 0);
select pg_temp.fails('a custom form of another school does not exist here', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :B, 'open_day', 'idem-xt-00001', '{"parent_name":"A","phone":"9876543210","child_name":"B","class_applying":"1"}', :GRANT, '{}', '{}'), 'P0404');

-- 5. abuse control
select public.site_form_receive(:A, 'open_day', 'idem-trap-001', '{"parent_name":"Bot","phone":"9876500001","child_name":"Bot","class_applying":"1"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-bot', true, 4000) as rt \gset
select pg_temp.ok('a filled trap is recorded as rejected and sends nothing', (:'rt'::jsonb ->> 'reason') = 'trap'
  and (select status from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-trap-001') = 'rejected'
  and (select count(*) from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-trap-001') = 0);
select pg_temp.ok('an instant post is rejected as too fast', (public.site_form_receive(:A, 'open_day', 'idem-fast-001', '{"parent_name":"Bot","phone":"9876500002","child_name":"Bot","class_applying":"1"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-fast', false, 300) ->> 'reason') = 'too_fast');
select pg_temp.ok('several links in the answers are rejected', (public.site_form_receive(:A, 'open_day', 'idem-link-001', '{"parent_name":"Bot","phone":"9876500003","child_name":"Bot","class_applying":"1","message":"http://a.example http://b.example http://c.example"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-link', false, 4000) ->> 'reason') = 'links');
select public.site_form_receive(:A, 'open_day', 'idem-rl-000' || n, format('{"parent_name":"P%s","phone":"98765000%s","child_name":"C%s","class_applying":"1"}', n, lpad(n::text, 2, '0'), n)::jsonb, :GRANT::jsonb, '{}', '{}', null, null, 'ip-flood', false, 4000) from generate_series(10, 14) n;
select pg_temp.ok('the sixth post from one address in ten minutes is refused without a row',
  (public.site_form_receive(:A, 'open_day', 'idem-rl-00015', '{"parent_name":"P15","phone":"9876500015","child_name":"C15","class_applying":"1"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-flood', false, 4000) ->> 'reason') = 'rate_limited'
  and (select count(*) from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-rl-00015') = 0);
select pg_temp.ok('another address is unaffected', (public.site_form_receive(:A, 'open_day', 'idem-rl-00016', '{"parent_name":"P16","phone":"9876500016","child_name":"C16","class_applying":"1"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-other', false, 4000) ->> 'status') = 'queued');

-- 6. consents are immutable; privileges
select pg_temp.fails('a consent record cannot be changed', format('update public.site_form_consents set granted = true where submission_id = %L', :'s1'), '55000');
set role anon;
select pg_temp.fails('anon cannot read forms', 'select count(*) from public.site_forms', '42501');
select pg_temp.fails('anon cannot read answers', 'select count(*) from public.site_form_submission_data', '42501');
select pg_temp.fails('anon cannot call the receive function', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-anon-001', '{}', '[]', '{}', '{}'), '42501');
reset role;
set role authenticated;
select pg_temp.fails('a signed-in user cannot read consent records', 'select count(*) from public.site_form_consents', '42501');
select pg_temp.fails('a signed-in user cannot call the staff report directly', format('select public.site_attribution_report(%L,%L,current_date,current_date)', :PR, :A), '42501');
reset role;

-- 7. versions: a new version supersedes, old receipts keep their version
select public.site_form_save_draft(:ED, :A, 'open_day', 'Open day', 'admission_enquiry', replace(:SCHEMA, '"LKG",', '"LKG","Prep",')::jsonb, :CONSENTS::jsonb) as v2 \gset
select pg_temp.ok('a second draft becomes version 2', (select version from public.site_form_versions where id = :'v2') = 2);
select pg_temp.ok('the published version is unchanged until the principal publishes', (select version from public.site_form_versions where id = (select published_version_id from public.site_forms where tenant_id = :A and form_key = 'open_day')) = 1);
select public.site_form_publish(:PR, :A, :'v2') as ver2 \gset
select pg_temp.ok('version 2 is live and version 1 is superseded', :ver2 = 2 and (select state from public.site_form_versions where id = :'v1') = 'superseded');
select pg_temp.ok('a new option now works', (public.site_form_receive(:A, 'open_day', 'idem-v2-0001', '{"parent_name":"Meena","phone":"9876511111","child_name":"Sia","class_applying":"Prep"}', :GRANT::jsonb, '{}', '{}', null, null, 'ip-v2', false, 4000) ->> 'form_version') = '2');
select pg_temp.ok('the first receipt still points to version 1', (select form_version from public.site_form_submissions where id = :'s1') = 1);

-- 8. campaigns and attribution
select public.site_campaign_upsert(:ED, :A, 'Winter-Open-Day', 'Winter open day', 'search', true, null, null) as c1 \gset
select pg_temp.fails('a bad campaign key is refused', format('select public.site_campaign_upsert(%L,%L,%L,%L,%L,true,null,null)', :ED, :A, 'Bad Key!', 'x', 'search'), '23514');
select public.site_form_receive(:A, 'open_day', 'idem-camp-001', '{"parent_name":"Kiran","phone":"9876522222","child_name":"Dev","class_applying":"2"}', :GRANT::jsonb, '{"source":"google","medium":"cpc","campaign":"winter-open-day"}', '{}', null, null, 'ip-camp', false, 4000);
select public.site_form_receive(:A, 'open_day', 'idem-camp-002', '{"parent_name":"Leela","phone":"9876533333","child_name":"Esha","class_applying":"2"}', :GRANT::jsonb, '{"source":"flyer","campaign":"unlisted-one"}', '{}', null, null, 'ip-camp2', false, 4000);
select pg_temp.ok('a registered campaign is linked, an unregistered one is not', (select campaign_id from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-camp-001') = :'c1'::uuid
  and (select campaign_id from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-camp-002') is null);
select public.site_attribution_report(:ED, :A, current_date - 1, current_date) as rep \gset
select pg_temp.ok('the report counts per campaign and flags unregistered ones', (:'rep'::jsonb -> 'by_campaign' -> 0 ->> 'campaign') = 'winter-open-day' and (:'rep'::jsonb -> 'by_campaign' -> 0 ->> 'total') = '1'
  and (:'rep'::jsonb ->> 'unregistered_campaigns') = '2' and (:'rep'::jsonb -> 'rejected' ->> 'trap') = '1');
select pg_temp.ok('the report holds no personal data', position('Kiran' in :'rep') = 0 and position('9876522222' in :'rep') = 0);
select pg_temp.fails('a range over a year is refused', format('select public.site_attribution_report(%L,%L,current_date - 400,current_date)', :ED, :A), '22023');
select pg_temp.ok('another school''s report is empty of this school''s data', (public.site_attribution_report(:PB, :B, current_date - 1, current_date) ->> 'total') = '0');

-- 9. hand-off recovery: dead-lettered events become failed receipts, can be requeued; processed events mark delivered
select id as ev_dead from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-camp-001' \gset
select id as ev_done from public.domain_events where tenant_id = :A and idempotency_key = 'admission.lead:idem-camp-002' \gset
update public.domain_events set status = 'dead_letter', last_error = 'crm unavailable' where id = :'ev_dead';
update public.domain_events set status = 'processed', processed_at = now() where id = :'ev_done';
select public.site_enquiry_reconcile(100) as rc \gset
select pg_temp.ok('reconcile marks failed and delivered receipts', (:'rc'::jsonb ->> 'failed')::int >= 1 and (:'rc'::jsonb ->> 'delivered')::int >= 1
  and (select status from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-camp-001') = 'failed'
  and (select status from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-camp-002') = 'delivered');
select pg_temp.ok('reconcile is safe to repeat', (public.site_enquiry_reconcile(100) ->> 'failed') = '0');
select pg_temp.ok('health reports the failure', (public.site_enquiry_health(:ED, :A) ->> 'dead_lettered_events')::int = 1);
select public.site_enquiry_requeue_failed(:ED, :A, 10) as nreq \gset
select pg_temp.ok('an editor requeues the failed hand-off', :nreq = 1
  and (select status from public.domain_events where id = :'ev_dead') = 'pending'
  and (select status from public.site_form_submissions where tenant_id = :A and idempotency_key = 'idem-camp-001') = 'queued');
select pg_temp.fails('a stranger cannot requeue', format('select public.site_enquiry_requeue_failed(%L,%L,10)', :PB, :A), '42501');

-- 10. reading an answer is restricted and audited; retention erases it
select pg_temp.fails('an editor cannot read a submission''s answers', format('select public.site_submission_get(%L,%L,%L)', :ED, :A, :'s1'), '42501');
select pg_temp.fails('another school''s principal cannot read it', format('select public.site_submission_get(%L,%L,%L)', :PB, :B, :'s1'), 'P0404');
select public.site_submission_get(:PR, :A, :'s1') as got \gset
select pg_temp.ok('the principal reads it, with its consents, and the read is audited', (:'got'::jsonb -> 'fields' ->> 'child_name') = 'Ravi' and jsonb_array_length(:'got'::jsonb -> 'consents') = 2
  and exists (select 1 from public.dpdp_audit_logs where tenant_id = :A and action = 'site.submission_read' and resource_id = :'s1'));
update public.site_form_submission_data set purge_after = now() - interval '1 minute' where submission_id = :'s1';
select public.site_form_data_purge(100) as npurged \gset
select pg_temp.ok('the purge erases the answers and keeps the receipt', :npurged >= 1
  and (select fields from public.site_form_submission_data where submission_id = :'s1') = '{}'::jsonb
  and (select (public.site_submission_get(:PR, :A, :'s1') ->> 'purged')) = 'true'
  and exists (select 1 from public.site_form_submissions where id = :'s1'));

-- 11. retirement, and the original enquiry entry point
select id as fid from public.site_forms where tenant_id = :A and form_key = 'open_day' \gset
select public.site_form_retire(:PR, :A, :'fid');
select pg_temp.ok('a retired form is no longer public', public.site_public_form(:A, 'open_day') is null);
select pg_temp.fails('a retired form refuses posts', format('select public.site_form_receive(%L,%L,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,null,null,null,false,null)', :A, 'open_day', 'idem-ret-0001', '{"parent_name":"A","phone":"9876500099","child_name":"B","class_applying":"1"}', :GRANT, '{}', '{}'), 'P0404');
select public.site_enquiry_receive(:B, 'idem-legacy-0001', '{"parent_name":"Old","phone":"+919876500055","child_name":"Path","class_applying":"3"}', '{"source":"site"}', 'admissions', null, true, 'v1', null) as leg \gset
select pg_temp.ok('the original enquiry function still works and now records consent', (:'leg'::jsonb ->> 'status') = 'queued'
  and (select granted from public.site_form_consents where tenant_id = :B and kind = 'data_processing' limit 1) is true);

\echo ALL FORMS AND CRM DB TESTS PASSED
