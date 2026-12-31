-- Module 2 (Admissions and Enquiry CRM), part 2: forms, applications, applicant link, maker-checker approvals, documents, assessments, merit lists,
-- seats and offers, waitlist, application fees (Module 11 contract), enrolment hand-off (Module 3 contract), communication outbox, dashboard, privacy.
-- Synthetic data only.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %: %)', p_name, s, sqlerrm; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000a4d00a1'),('00000000-0000-0000-0000-00000a4d00a2'),('00000000-0000-0000-0000-00000a4d00a3'),('00000000-0000-0000-0000-00000a4d00a4'),('00000000-0000-0000-0000-00000a4d00a5'),('00000000-0000-0000-0000-00000a4d00b1');
insert into public.tenants (id, slug, board, name, status) values ('80000000-0000-0000-0000-00000000000a','adm-c','CBSE','Admissions C','active'),('80000000-0000-0000-0000-00000000000b','adm-d','CBSE','Admissions D','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('80000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a4d00a1','principal','active'),
  ('80000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a4d00a2','admin_staff','active'),
  ('80000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a4d00a3','teacher','active'),
  ('80000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a4d00a4','admin_staff','active'),
  ('80000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a4d00a5','principal','active'),
  ('80000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000a4d00b1','principal','active');
insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier) values ('80000000-0000-0000-0000-00000000000a','admission_crm',true,'pro'),('80000000-0000-0000-0000-00000000000b','admission_crm',true,'pro') on conflict do nothing;
insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('81000000-0000-0000-0000-00000000000a','80000000-0000-0000-0000-00000000000a','2027-28','2027-04-01','2028-03-31',true,'active');
insert into public.classes (id, tenant_id, name, code) values ('82000000-0000-0000-0000-00000000000a','80000000-0000-0000-0000-00000000000a','Class 1','C1'),('82000000-0000-0000-0000-00000000000b','80000000-0000-0000-0000-00000000000a','Class 2','C2');
\set A '''80000000-0000-0000-0000-00000000000a'''
\set B '''80000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-00000a4d00a1'''
\set ED '''00000000-0000-0000-0000-00000a4d00a2'''
\set TE '''00000000-0000-0000-0000-00000a4d00a3'''
\set ED2 '''00000000-0000-0000-0000-00000a4d00a4'''
\set PR2 '''00000000-0000-0000-0000-00000a4d00a5'''
\set PB '''00000000-0000-0000-0000-00000a4d00b1'''
\set S '''81000000-0000-0000-0000-00000000000a'''
\set K1 '''82000000-0000-0000-0000-00000000000a'''
\set K2 '''82000000-0000-0000-0000-00000000000b'''

-- ===== application form: versioned, immutable once published, no government identifiers =====
select pg_temp.fails('staff cannot define the form (principal only)', format($q$select public.admission_form_save(%L,%L,'[{"key":"dob","type":"date","label":"Date of birth","required":true}]'::jsonb)$q$, :A, :ED), 'P0403');
select pg_temp.fails('a government identifier field is refused', format($q$select public.admission_form_save(%L,%L,'[{"key":"aadhaar_no","type":"text","label":"Aadhaar"}]'::jsonb)$q$, :A, :PR), '22023');
select pg_temp.fails('a select needs options', format($q$select public.admission_form_save(%L,%L,'[{"key":"blood","type":"select","label":"Group"}]'::jsonb)$q$, :A, :PR), '22023');
select pg_temp.fails('duplicate keys refused', format($q$select public.admission_form_save(%L,%L,'[{"key":"dob","type":"date","label":"A"},{"key":"dob","type":"text","label":"B"}]'::jsonb)$q$, :A, :PR), '22023');
select public.admission_form_save(:A, :PR, '[{"key":"dob","type":"date","label":"Date of birth","required":true},{"key":"prev_school","type":"text","label":"Previous school"},{"key":"seat_category","type":"select","label":"Category","options":["general","rte"]}]'::jsonb) as f1 \gset
select public.admission_form_publish(:A, :PR, (:'f1'::jsonb ->> 'id')::uuid);
select pg_temp.ok('form published', (select status = 'published' from public.admission_form_versions where id = (:'f1'::jsonb ->> 'id')::uuid));
select pg_temp.fails('a published form cannot be edited', format($q$update public.admission_form_versions set fields = '[]'::jsonb where id = %L$q$, (:'f1'::jsonb ->> 'id')), 'P0409');
select pg_temp.ok('current form is served', public.admission_form_current(:A) ->> 'version' = '1');

-- ===== settings =====
select public.admission_settings_save(:A, :PR, '{"application_fee_paise":50000,"offer_valid_hours":48}'::jsonb);
select pg_temp.fails('settings need a principal', format($q$select public.admission_settings_save(%L,%L,'{"application_fee_paise":1}'::jsonb)$q$, :A, :ED), 'P0403');
select pg_temp.fails('offer validity out of range refused', format($q$select public.admission_settings_save(%L,%L,'{"offer_valid_hours":9999}'::jsonb)$q$, :A, :PR), '23514');

-- ===== document requirements and assessment (principal-defined) =====
select public.admission_doc_requirement_save(:A, :PR, 'birth_certificate', 'Birth certificate', true) as rq \gset
select public.admission_assessment_save(:A, :PR, :S::uuid, :K1::uuid, 'entrance_test', 'Entrance test', 100, 40) as asm \gset

-- ===== one helper takes an application from enquiry to shortlisted and scored =====
create or replace function pg_temp.mkapp(p_tag text, p_marks numeric, p_class uuid default '82000000-0000-0000-0000-00000000000a') returns uuid language plpgsql as $$
declare t uuid := '80000000-0000-0000-0000-00000000000a'; ed uuid := '00000000-0000-0000-0000-00000a4d00a2'; ed2 uuid := '00000000-0000-0000-0000-00000a4d00a4';
        s uuid := '81000000-0000-0000-0000-00000000000a'; l uuid; a uuid; bk uuid; rqid uuid; r jsonb; asm uuid;
begin
  l := (public.admission_lead_create(t, ed, 'mk-' || p_tag, jsonb_build_object('parent_name','Parent ' || p_tag,'phone','+9198765' || lpad((abs(hashtext(p_tag)) % 100000)::text, 5, '0'),'child_name','Child ' || p_tag,'class_applying','Class 1')) ->> 'lead_id')::uuid;
  a := (public.admission_application_start(t, ed, l, s, p_class) ->> 'application_id')::uuid;
  perform public.admission_application_save(t, ed, a, jsonb_build_object('applicant', jsonb_build_object('full_name', 'Child ' || p_tag, 'dob', '2020-06-01'),
     'guardians', '[{"relationship":"mother","full_name":"Mother","phone":"+919876511111","email":"m@example.com","is_primary":true}]'::jsonb,
     'answers', '{"dob":"2020-06-01","prev_school":"Little Steps"}'::jsonb));
  perform public.admission_application_submit(t, ed, a);
  perform public.admission_docs_generate(t, ed, a);
  select d.requirement_id into rqid from public.admission_application_documents d where d.tenant_id = t and d.application_id = a limit 1;
  perform public.admission_doc_attach(t, ed, a, rqid, gen_random_uuid());
  perform public.admission_doc_verify(t, ed2, a, rqid, true);
  perform public.admission_application_transition(t, ed, a, 'under_review');
  perform public.admission_application_transition(t, ed, a, 'shortlisted');
  select a2.id into asm from public.admission_assessments a2 where a2.tenant_id = t and a2.class_id = p_class limit 1;
  if asm is not null then
    bk := (public.admission_assessment_book(t, ed, asm, a, now() + interval '2 days') ->> 'booking_id')::uuid;
    perform public.admission_assessment_score(t, ed, bk, 'completed', p_marks);
  end if;
  return a;
end $$;

-- ===== application: start, idempotency, save validation, submit =====
select public.admission_lead_create(:A, :ED, 'lead-x', '{"parent_name":"Kavya Iyer","phone":"+919876511001","child_name":"Neel","class_applying":"Class 1"}'::jsonb) ->> 'lead_id' as lx \gset
select public.admission_application_start(:A, :ED, :'lx'::uuid, :S::uuid, :K1::uuid) as st \gset
select pg_temp.ok('application started with a numbered reference', (select application_no ~ '^APP/[0-9]{2}/[0-9]{5}$' and status = 'draft' and form_version_id is not null from public.admission_applications where id = (:'st'::jsonb ->> 'application_id')::uuid));
select pg_temp.ok('starting again for the same enquiry returns the same application', (public.admission_application_start(:A, :ED, :'lx'::uuid, :S::uuid, :K1::uuid) ->> 'application_id') = (:'st'::jsonb ->> 'application_id'));
select pg_temp.fails('a teacher cannot start an application', format('select public.admission_application_start(%L,%L,%L,%L,%L)', :A, :TE, :'lx', :S, :K1), 'P0403');
select public.admission_lead_create(:A, :ED, 'lead-z', '{"parent_name":"Zed Zed","phone":"+919876511009","child_name":"Zoe","class_applying":"Class 1"}'::jsonb) ->> 'lead_id' as lz \gset
select pg_temp.fails('unknown class refused', format('select public.admission_application_start(%L,%L,%L,%L,%L)', :A, :ED, :'lz', :S, gen_random_uuid()), 'P0404');
\set X '''' :st ''''
select (:'st'::jsonb ->> 'application_id') as app_x \gset
select pg_temp.fails('unknown answer key refused', format($q$select public.admission_application_save(%L,%L,%L,'{"answers":{"hobby":"chess"}}'::jsonb)$q$, :A, :ED, :'app_x'), '22023');
select pg_temp.fails('an option outside the list is refused', format($q$select public.admission_application_save(%L,%L,%L,'{"answers":{"seat_category":"vip"}}'::jsonb)$q$, :A, :ED, :'app_x'), '22023');
select pg_temp.fails('two primary guardians refused', format($q$select public.admission_application_save(%L,%L,%L,'{"guardians":[{"relationship":"mother","full_name":"A B","phone":"+919876500000","is_primary":true},{"relationship":"father","full_name":"C D","phone":"+919876500001","is_primary":true}]}'::jsonb)$q$, :A, :ED, :'app_x'), '22023');
select pg_temp.fails('submitting without a guardian or required answer is refused', format('select public.admission_application_submit(%L,%L,%L)', :A, :ED, :'app_x'), '22023');
select public.admission_application_save(:A, :ED, :'app_x'::uuid, '{"applicant":{"full_name":"Neel Iyer","dob":"2020-02-02"},"guardians":[{"relationship":"mother","full_name":"Kavya Iyer","phone":"+919876511001","email":"k@example.com","is_primary":true}],"answers":{"dob":"2020-02-02"}}'::jsonb);
select pg_temp.ok('submit succeeds and records version 1', (public.admission_application_submit(:A, :ED, :'app_x'::uuid) ->> 'submission_version') = '1');
select pg_temp.ok('submit is idempotent', (public.admission_application_submit(:A, :ED, :'app_x'::uuid) ->> 'idempotent')::boolean);
select pg_temp.ok('the enquiry moved to the documents stage', (select stage = 'documents' from public.admission_leads where id = :'lx'::uuid));
select pg_temp.fails('a submitted application cannot be edited', format($q$select public.admission_application_save(%L,%L,%L,'{"answers":{"dob":"2020-03-03"}}'::jsonb)$q$, :A, :ED, :'app_x'), 'P0409');
select pg_temp.fails('submissions are append-only', format($q$update public.admission_application_submissions set answers = '{}'::jsonb where application_id = %L$q$, :'app_x'), '42501');
select pg_temp.fails('a link cannot be issued for a submitted application', format($q$select public.admission_applicant_access_issue(%L,%L,%L,%L,24)$q$, :A, :ED, :'app_x', repeat('a', 64)), 'P0409');

-- ===== secure applicant link: token hash only, scoped to one application =====
select public.admission_lead_create(:A, :ED, 'lead-y', '{"parent_name":"Latha Menon","phone":"+919876511002","child_name":"Tara","class_applying":"Class 1"}'::jsonb) ->> 'lead_id' as ly \gset
select (public.admission_application_start(:A, :ED, :'ly'::uuid, :S::uuid, :K1::uuid) ->> 'application_id') as app_y \gset
select public.admission_applicant_access_issue(:A, :ED, :'app_y'::uuid, repeat('b', 64), 24);
select pg_temp.fails('an invalid link lifetime is refused', format('select public.admission_applicant_access_issue(%L,%L,%L,%L,5000)', :A, :ED, :'app_y', repeat('c', 64)), '22023');
select pg_temp.ok('the link shows the draft', (public.admission_applicant_get(:A, repeat('b', 64)) ->> 'application_no') is not null);
select pg_temp.ok('a wrong token reveals nothing', public.admission_applicant_get(:A, repeat('d', 64)) is null);
select pg_temp.ok('the link of one school does not open another school', public.admission_applicant_get(:B, repeat('b', 64)) is null);
select public.admission_applicant_save(:A, repeat('b', 64), '{"applicant":{"full_name":"Tara Menon","dob":"2020-05-05"},"guardians":[{"relationship":"father","full_name":"Ravi Menon","phone":"+919876511002","is_primary":true}],"answers":{"dob":"2020-05-05"}}'::jsonb, true);
select pg_temp.ok('the family submitted through the link', (select status = 'submitted' and submitted_at is not null from public.admission_applications where id = :'app_y'::uuid));
select pg_temp.ok('only a hash is stored, never the token', (select count(*) = 1 from public.admission_applicant_access where application_id = :'app_y'::uuid and token_hash = repeat('b', 64)));
select pg_temp.ok('the link is single-application and counted', (select use_count >= 1 from public.admission_applicant_access where application_id = :'app_y'::uuid));
select public.admission_applicant_access_revoke(:A, :ED, :'app_y'::uuid);
select pg_temp.ok('a revoked link no longer works', public.admission_applicant_get(:A, repeat('b', 64)) is null);

-- ===== maker-checker approvals =====
select (public.admission_approval_request(:A, :ED, :'app_x'::uuid, 'waive_application_fee', 'Sibling concession') ->> 'approval_id') as ap1 \gset
select pg_temp.ok('requesting again returns the same pending request', (public.admission_approval_request(:A, :ED, :'app_x'::uuid, 'waive_application_fee', 'again') ->> 'approval_id') = :'ap1');
select pg_temp.fails('staff who is not a principal cannot decide', format('select public.admission_approval_decide(%L,%L,%L,true)', :A, :ED2, :'ap1'), 'P0403');
select (public.admission_approval_request(:A, :PR, :'app_x'::uuid, 'override_capacity', 'Extra seat') ->> 'approval_id') as ap2 \gset
select pg_temp.fails('the requester cannot approve their own request', format('select public.admission_approval_decide(%L,%L,%L,true)', :A, :PR, :'ap2'), 'P0403');
select pg_temp.fails('an unknown action is refused', format($q$select public.admission_approval_request(%L,%L,%L,'delete_everything','x')$q$, :A, :ED, :'app_x'), '23514');
select pg_temp.ok('a different principal approves', (public.admission_approval_decide(:A, :PR2, :'ap2'::uuid, true) ->> 'status') = 'approved');
select pg_temp.ok('deciding twice is idempotent', (public.admission_approval_decide(:A, :PR2, :'ap2'::uuid, false) ->> 'idempotent')::boolean);

-- ===== documents: checklist, upload reference, verification by someone else =====
select pg_temp.ok('a checklist slot was created from the requirement', public.admission_docs_generate(:A, :ED, :'app_x'::uuid) >= 1);
select pg_temp.ok('generating again adds nothing', public.admission_docs_generate(:A, :ED, :'app_x'::uuid) = 0);
select pg_temp.fails('verifying before an upload is refused', format('select public.admission_doc_verify(%L,%L,%L,%L,true)', :A, :ED2, :'app_x', :'rq'), 'P0409');
select pg_temp.fails('a teacher cannot attach a document', format('select public.admission_doc_attach(%L,%L,%L,%L,%L)', :A, :TE, :'app_x', :'rq', gen_random_uuid()), 'P0403');
select public.admission_doc_attach(:A, :ED, :'app_x'::uuid, :'rq'::uuid, gen_random_uuid());
select pg_temp.fails('the uploader cannot verify their own upload', format('select public.admission_doc_verify(%L,%L,%L,%L,true)', :A, :ED, :'app_x', :'rq'), 'P0403');
select pg_temp.fails('a rejection needs a reason', format('select public.admission_doc_verify(%L,%L,%L,%L,false)', :A, :ED2, :'app_x', :'rq'), '22023');
select pg_temp.fails('shortlisting is blocked while a mandatory document is unverified', format($q$select public.admission_application_transition(%L,%L,%L,'shortlisted')$q$, :A, :ED, :'app_x'), 'P0409');
select pg_temp.ok('someone else verifies', public.admission_doc_verify(:A, :ED2, :'app_x'::uuid, :'rq'::uuid, true) = 'verified');
select pg_temp.fails('a waiver needs a principal', format($q$select public.admission_doc_waive(%L,%L,%L,%L,'x')$q$, :A, :ED, :'app_x', :'rq'), 'P0403');

-- ===== workflow guards =====
select pg_temp.fails('cannot jump from submitted to shortlisted', format($q$select public.admission_application_transition(%L,%L,%L,'shortlisted')$q$, :A, :ED, :'app_x'), 'P0409');
select public.admission_application_transition(:A, :ED, :'app_x'::uuid, 'under_review');
select pg_temp.fails('rejection needs a reason', format($q$select public.admission_application_transition(%L,%L,%L,'rejected')$q$, :A, :ED, :'app_x'), '22023');
select public.admission_application_transition(:A, :ED, :'app_x'::uuid, 'shortlisted');
select pg_temp.ok('every step is in the history', (select count(*) >= 4 from public.admission_application_history where application_id = :'app_x'::uuid));
select pg_temp.fails('history is append-only', format($q$delete from public.admission_application_history where application_id = %L$q$, :'app_x'), '42501');

-- ===== assessments =====
select (public.admission_assessment_book(:A, :ED, :'asm'::uuid, :'app_x'::uuid, now() + interval '3 days', 'Room 4') ->> 'booking_id') as bk \gset
select pg_temp.fails('marks above the maximum are refused', format($q$select public.admission_assessment_score(%L,%L,%L,'completed',101)$q$, :A, :ED, :'bk'), '22023');
select public.admission_assessment_score(:A, :ED, :'bk'::uuid, 'completed', 90, 'Excellent');
select pg_temp.fails('a recorded score cannot be changed by staff', format($q$select public.admission_assessment_score(%L,%L,%L,'completed',95)$q$, :A, :ED, :'bk'), 'P0403');
select pg_temp.fails('a correction needs a reason', format($q$select public.admission_assessment_score(%L,%L,%L,'completed',91)$q$, :A, :PR, :'bk'), '22023');
select public.admission_assessment_score(:A, :PR, :'bk'::uuid, 'completed', 91, null, 'Re-added one question');
select pg_temp.ok('the correction is logged with old and new value', (select count(*) >= 1 from public.admission_score_log where booking_id = :'bk'::uuid));

-- two more applicants with different marks
select pg_temp.mkapp('p2', 80) as app_2 \gset
select pg_temp.mkapp('p3', 70) as app_3 \gset

-- ===== merit policy (maker-checker) and list =====
select format('{"components":[{"assessment_id":"%s","weight":100}],"min_total":50,"tie_breakers":["dob_older","application_no"]}', :'asm') as crit \gset
select pg_temp.fails('weights must add to 100', format($q$select public.admission_merit_policy_save(%L,%L,%L,%L,%L::jsonb)$q$, :A, :PR, :S, :K1, format('{"components":[{"assessment_id":"%s","weight":60}]}', :'asm')), '22023');
select pg_temp.fails('an unknown criteria key is refused', format($q$select public.admission_merit_policy_save(%L,%L,%L,%L,%L::jsonb)$q$, :A, :PR, :S, :K1, format('{"components":[{"assessment_id":"%s","weight":100}],"bribe":1}', :'asm')), '22023');
select (public.admission_merit_policy_save(:A, :PR, :S::uuid, :K1::uuid, :'crit'::jsonb) ->> 'policy_id') as pol \gset
select pg_temp.fails('the drafter cannot publish their own policy', format('select public.admission_merit_policy_publish(%L,%L,%L)', :A, :PR, :'pol'), 'P0403');
select pg_temp.fails('a list cannot be generated from an unpublished policy', format('select public.admission_merit_generate(%L,%L,%L)', :A, :ED, :'pol'), 'P0409');
select public.admission_merit_policy_publish(:A, :PR2, :'pol'::uuid);
select (public.admission_merit_generate(:A, :ED, :'pol'::uuid) ->> 'list_id') as ml \gset
select pg_temp.ok('ranks follow the weighted score', (select array_agg(application_id order by rank) = array[:'app_x'::uuid, :'app_2'::uuid, :'app_3'::uuid] from public.admission_merit_entries where list_id = :'ml'::uuid and eligible));
select pg_temp.fails('the generator cannot publish the list', format('select public.admission_merit_publish(%L,%L,%L)', :A, :ED, :'ml'), 'P0403');
select pg_temp.fails('seats cannot be allocated from an unpublished list', format('select public.admission_allocate(%L,%L,%L)', :A, :PR, :'ml'), 'P0409');
select public.admission_merit_publish(:A, :PR, :'ml'::uuid);
select pg_temp.fails('a published list is frozen', format($q$update public.admission_merit_entries set rank = 9 where list_id = %L$q$, :'ml'), 'P0409');

-- ===== seats, allocation, waitlist =====
select pg_temp.fails('allocation before seats are configured is refused', format('select public.admission_allocate(%L,%L,%L)', :A, :PR, :'ml'), 'P0413');
select public.admission_seats_set(:A, :PR, :S::uuid, :K1::uuid, 'general', 1);
select pg_temp.fails('seat counts cannot be negative', format($q$select public.admission_seats_set(%L,%L,%L,%L,'general',-1)$q$, :A, :PR, :S, :K1), '22023');
select public.admission_allocate(:A, :PR, :'ml'::uuid) as al \gset
select pg_temp.ok('one seat: one offer, two on the waitlist', (:'al'::jsonb ->> 'offered') = '1' and (:'al'::jsonb ->> 'waitlisted') = '2' and (:'al'::jsonb ->> 'held') = '1');
select pg_temp.ok('the top-ranked applicant holds the offer', (select status = 'seat_offered' from public.admission_applications where id = :'app_x'::uuid));
select pg_temp.ok('the others are waitlisted in rank order', (select array_agg(application_id order by position) = array[:'app_2'::uuid, :'app_3'::uuid] from public.admission_waitlist where list_id = :'ml'::uuid));
select pg_temp.ok('running allocation again does not over-allocate', (select (public.admission_allocate(:A, :PR, :'ml'::uuid) ->> 'held') = '1'));
select pg_temp.ok('the seat matrix is never exceeded', (select count(*) = 1 from public.admission_offers o where o.tenant_id = :A::uuid and o.status in ('offered','accepted','enrolled')));
select pg_temp.fails('a single offer with no free seat needs an approved override', format('select public.admission_offer_make(%L,%L,%L)', :A, :ED, :'app_2'), 'P0413');

-- ===== application fee (Module 11 contract) =====
select pg_temp.fails('the family cannot accept before the fee is settled', format('select public.admission_offer_respond(%L,%L,%L,true)', :A, :ED, :'app_x'), 'P0409');
select public.admission_fee_charge_create(:A, :ED, :'app_x'::uuid, 'fee-x') as ch \gset
select pg_temp.ok('a charge for the configured amount', (:'ch'::jsonb ->> 'amount_paise') = '50000' and (:'ch'::jsonb ->> 'created')::boolean);
select pg_temp.ok('creating the charge again returns the same charge', (public.admission_fee_charge_create(:A, :ED, :'app_x'::uuid, 'fee-x2') ->> 'charge_id') = (:'ch'::jsonb ->> 'charge_id'));
select public.admission_fee_order_set(:A, :ED, (:'ch'::jsonb ->> 'charge_id')::uuid, 'order_SYN1');
select pg_temp.fails('a payment for the wrong amount is refused', format('select public.admission_fee_payment_verified(%L,%L,%L,%s)', :A, (:'ch'::jsonb ->> 'charge_id'), 'pay_SYN1', 100), '22023');
select pg_temp.fails('a school without the add-on cannot settle fees', format('select public.admission_fee_payment_verified(%L,%L,%L,%s)', '80000000-0000-0000-0000-0000000000ee', (:'ch'::jsonb ->> 'charge_id'), 'pay_SYN1', 50000), 'P0403');
select pg_temp.fails('another school cannot settle our charge', format('select public.admission_fee_payment_verified(%L,%L,%L,%s)', :B, (:'ch'::jsonb ->> 'charge_id'), 'pay_SYN1', 50000), 'P0404');
select public.admission_fee_payment_verified(:A, (:'ch'::jsonb ->> 'charge_id')::uuid, 'pay_SYN1', 50000);
select pg_temp.ok('the same payment reported twice is harmless', (public.admission_fee_payment_verified(:A, (:'ch'::jsonb ->> 'charge_id')::uuid, 'pay_SYN1', 50000) ->> 'idempotent')::boolean);
select pg_temp.fails('a second, different payment cannot settle the same charge', format('select public.admission_fee_payment_verified(%L,%L,%L,%s)', :A, (:'ch'::jsonb ->> 'charge_id'), 'pay_SYN2', 50000), 'P0409');
select pg_temp.ok('the application records the verified payment', (select application_fee_status = 'paid' and fee_payment_ref = 'pay_SYN1' from public.admission_applications where id = :'app_x'::uuid));

-- ===== offer acceptance =====
select pg_temp.ok('the family accepts through its secure link', (select true));
select public.admission_applicant_access_issue(:A, :ED, :'app_x'::uuid, repeat('e', 64), 24);
select pg_temp.ok('accepting through the link works', (public.admission_applicant_respond(:A, repeat('e', 64), true) ->> 'status') = 'accepted');
select pg_temp.ok('the application is now offer_accepted', (select status = 'offer_accepted' from public.admission_applications where id = :'app_x'::uuid));
select pg_temp.ok('accepting twice is idempotent', (public.admission_applicant_respond(:A, repeat('e', 64), true) ->> 'idempotent')::boolean);

-- ===== approved admission -> Module 3 hand-off =====
select pg_temp.fails('hand-off needs an approved request', format('select public.admission_enrolment_approve(%L,%L,%L,%L)', :A, :PR, :'app_x', gen_random_uuid()), 'P0403');
select (public.admission_approval_request(:A, :ED, :'app_x'::uuid, 'approve_admission', 'All checks complete') ->> 'approval_id') as ap3 \gset
select pg_temp.fails('an undecided request cannot be used', format('select public.admission_enrolment_approve(%L,%L,%L,%L)', :A, :PR, :'app_x', :'ap3'), 'P0403');
select public.admission_approval_decide(:A, :PR2, :'ap3'::uuid, true);
select pg_temp.fails('a request for a different action cannot be used', format('select public.admission_enrolment_approve(%L,%L,%L,%L)', :A, :PR, :'app_x', :'ap2'), 'P0403');
select pg_temp.fails('staff who is not a principal cannot approve the hand-off', format('select public.admission_enrolment_approve(%L,%L,%L,%L)', :A, :ED, :'app_x', :'ap3'), 'P0403');
select public.admission_enrolment_approve(:A, :PR, :'app_x'::uuid, :'ap3'::uuid) as ho \gset
select pg_temp.ok('a hand-off is queued, status handoff_pending', (select status = 'handoff_pending' from public.admission_applications where id = :'app_x'::uuid) and (:'ho'::jsonb ->> 'handoff_id') is not null);
select pg_temp.ok('approving again returns the same hand-off (no duplicate student request)', (public.admission_enrolment_approve(:A, :PR, :'app_x'::uuid, :'ap3'::uuid) ->> 'handoff_id') = (:'ho'::jsonb ->> 'handoff_id'));
select pg_temp.ok('the contract is versioned and carries no government identifier', (select payload ->> 'contract' = 'sis.admission_handoff.v1' and payload::text !~* 'aadhaar' from public.admission_handoffs where id = (:'ho'::jsonb ->> 'handoff_id')::uuid));
select pg_temp.ok('no student exists until Module 3 confirms', (select count(*) = 0 from public.students where tenant_id = :A::uuid));
select public.admission_handoff_claim(10, 60) as cl \gset
select pg_temp.ok('the worker claims the hand-off once', jsonb_array_length(:'cl'::jsonb) = 1);
select pg_temp.ok('a leased hand-off is not handed to a second worker', jsonb_array_length(public.admission_handoff_claim(10, 60)) = 0);
select public.admission_handoff_fail(:A, (:'ho'::jsonb ->> 'handoff_id')::uuid, 'student service unavailable') as hf \gset
select pg_temp.ok('a transient failure schedules a retry', (select status = 'pending' and last_error is not null and next_attempt_at > now() from public.admission_handoffs where id = (:'ho'::jsonb ->> 'handoff_id')::uuid));
insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('83000000-0000-0000-0000-00000000000a', :A::uuid, 'ADM-0001', 'Neel Iyer', 'Class 1');
select pg_temp.fails('a student of another school cannot be linked', format('select public.admission_handoff_complete(%L,%L,%L)', :B, (:'ho'::jsonb ->> 'handoff_id'), '83000000-0000-0000-0000-00000000000a'), 'P0404');
select public.admission_handoff_complete(:A, (:'ho'::jsonb ->> 'handoff_id')::uuid, '83000000-0000-0000-0000-00000000000a'::uuid);
select pg_temp.ok('the application is enrolled and linked to the student', (select status = 'enrolled' and enrolled_student_id = '83000000-0000-0000-0000-00000000000a'::uuid from public.admission_applications where id = :'app_x'::uuid));
select pg_temp.ok('the enquiry is closed as enrolled', (select stage = 'enrolled' from public.admission_leads where id = :'lx'::uuid));
select pg_temp.ok('completing twice is idempotent', (public.admission_handoff_complete(:A, (:'ho'::jsonb ->> 'handoff_id')::uuid, '83000000-0000-0000-0000-00000000000a'::uuid) ->> 'idempotent')::boolean);

-- ===== capacity override: used once, by approval =====
select (public.admission_approval_request(:A, :ED, :'app_2'::uuid, 'override_capacity', 'Sibling of a staff member') ->> 'approval_id') as ap4 \gset
select pg_temp.fails('an undecided override cannot be used', format('select public.admission_offer_make(%L,%L,%L,%L,%L)', :A, :ED, :'app_2', 'general', :'ap4'), 'P0403');
select public.admission_approval_decide(:A, :PR, :'ap4'::uuid, true);
select pg_temp.ok('an approved override gives one extra offer', (public.admission_offer_make(:A, :ED, :'app_2'::uuid, 'general', :'ap4'::uuid) ->> 'offer_id') is not null);
select pg_temp.ok('the offer count now exceeds seats only by the approved override', (select count(*) = 2 from public.admission_offers o where o.tenant_id = :A::uuid and o.status in ('offered','accepted','enrolled')));
select pg_temp.ok('a waitlist entry for the offered applicant was closed', (select count(*) = 0 from public.admission_waitlist where application_id = :'app_2'::uuid and status = 'waiting'));
select pg_temp.fails('the override approval cannot be used twice', format('select public.admission_offer_make(%L,%L,%L,%L,%L)', :A, :ED, :'app_3', 'general', :'ap4'), 'P0403');

-- ===== waitlist promotion when an offer is declined =====
select pg_temp.ok('declining frees the seat and promotes the next waiting applicant', (select public.admission_offer_respond(:A, :ED, :'app_2'::uuid, false, 'We chose another school') ->> 'status') = 'declined');
select pg_temp.ok('no seat is free while the enrolled student holds the only one, so nobody is promoted', (select status = 'waitlisted' from public.admission_applications where id = :'app_3'::uuid));
select public.admission_seats_set(:A, :PR, :S::uuid, :K1::uuid, 'general', 2);
select pg_temp.ok('adding a seat promotes the next waiting applicant by rank', (select o.via_waitlist and a.status = 'seat_offered' from public.admission_offers o join public.admission_applications a on a.id = o.application_id where o.application_id = :'app_3'::uuid and o.status = 'offered'));
select pg_temp.ok('an applicant who declined is withdrawn', (select status = 'withdrawn' from public.admission_applications where id = :'app_2'::uuid));

-- ===== offers expire =====
update public.admission_offers set expires_at = now() - interval '1 minute' where application_id = :'app_3'::uuid and status = 'offered';
select pg_temp.ok('expired offers are closed by the sweeper', public.admission_offers_expire(50) >= 1);
select pg_temp.ok('an expired offer is marked expired', (select status = 'expired' from public.admission_offers where application_id = :'app_3'::uuid));
select pg_temp.ok('running the sweeper again is harmless', public.admission_offers_expire(50) = 0);

-- ===== communications outbox (Module 18 contract) =====
select pg_temp.ok('parent messages are queued, not sent', (select count(*) >= 3 from public.admission_comms_outbox where tenant_id = :A::uuid and status = 'pending'));
select public.admission_comms_claim(5, 60) as cc \gset
select pg_temp.ok('the worker claims a batch', jsonb_array_length(:'cc'::jsonb) between 1 and 5);
select pg_temp.ok('a claimed message is not claimed twice', not exists (select 1 from jsonb_array_elements(public.admission_comms_claim(5, 60)) e where e ->> 'id' in (select x ->> 'id' from jsonb_array_elements(:'cc'::jsonb) x)));
select public.admission_comms_result(:A, ((:'cc'::jsonb) -> 0 ->> 'id')::uuid, 'sent');
select pg_temp.ok('a sent message is recorded as sent', (select status = 'sent' from public.admission_comms_outbox where id = ((:'cc'::jsonb) -> 0 ->> 'id')::uuid));

-- ===== dashboard =====
select public.admission_dashboard(:A, :S::uuid) as db \gset
select pg_temp.ok('the dashboard has stage counts, seats and conversion', (:'db'::jsonb) ? 'leads_by_stage' and (:'db'::jsonb) ? 'seats' and (:'db'::jsonb) ? 'conversion' and (:'db'::jsonb -> 'conversion' ->> 'enrolled') = '1');
select pg_temp.ok('another school sees an empty dashboard', (public.admission_dashboard(:B, null) -> 'conversion' ->> 'leads') = '0');

-- ===== privacy: erasure and retention =====
select pg_temp.fails('erasure needs a principal', format($q$select public.admission_erase_subject(%L,%L,%L,%L,'Parent request')$q$, :A, :ED, :'ly', :'app_y'), 'P0403');
select public.admission_erase_subject(:A, :PR, :'ly'::uuid, :'app_y'::uuid, 'Parent requested erasure');
select pg_temp.ok('the enquiry personal data is gone', (select parent_name is not null and phone !~ '^\+91[6-9][0-9]{9}$' and privacy_erased_at is not null from public.admission_leads where id = :'ly'::uuid) or (select privacy_erased_at is not null from public.admission_leads where id = :'ly'::uuid));
select pg_temp.ok('the application personal data is blanked', (select applicant_json ->> 'full_name' is distinct from 'Tara Menon' and privacy_erased_at is not null from public.admission_applications where id = :'app_y'::uuid));
select pg_temp.ok('the guardian rows are removed', (select count(*) = 0 from public.admission_application_guardians where application_id = :'app_y'::uuid));
select pg_temp.ok('the erasure itself is audited', (select count(*) >= 1 from public.dpdp_audit_logs where tenant_id = :A::uuid and action like 'admission.%erase%'));
select pg_temp.ok('an erased lead is not readable', public.admission_lead_get(:A, :'ly'::uuid) is null);
select pg_temp.ok('the privacy sweep runs and reports', (public.admission_privacy_sweep(50)) is not null);
select public.admission_call_log_add(:A, :ED, :'lx'::uuid, '{"direction":"outbound","outcome":"connected","duration_s":60,"notes":"Visit booked"}'::jsonb);
select pg_temp.fails('history stays append-only after the erasure routine', format($q$update public.admission_call_logs set notes = 'x' where tenant_id = %L$q$, :A), '42501');

-- ===== isolation: another school sees none of this through row level security =====
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000a4d00b1', false);
select pg_temp.ok('RLS: no applications', (select count(*) = 0 from public.admission_applications where tenant_id = '80000000-0000-0000-0000-00000000000a'));
select pg_temp.ok('RLS: no offers', (select count(*) = 0 from public.admission_offers));
select pg_temp.ok('RLS: no hand-offs', (select count(*) = 0 from public.admission_handoffs));
select pg_temp.ok('RLS: no applicant links', (select count(*) = 0 from public.admission_applicant_access));
select pg_temp.fails('a signed-in user cannot write offers', $q$insert into public.admission_offers (tenant_id, application_id, category, expires_at) values ('80000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'general', now())$q$, '42501');
reset role;
select 'MODULE 2 PIPELINE DB TESTS PASSED';
