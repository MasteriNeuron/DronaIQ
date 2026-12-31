-- Module 2 (Admissions and Enquiry CRM), part 1: leads, sources, duplicate detection, counsellor assignment, follow-ups, call logs, tenant isolation.
-- Synthetic data only. Fixtures use their own tenants and users so they never collide with other suites sharing the database.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000a3d00a1'),('00000000-0000-0000-0000-00000a3d00a2'),('00000000-0000-0000-0000-00000a3d00a3'),('00000000-0000-0000-0000-00000a3d00a4'),('00000000-0000-0000-0000-00000a3d00a5'),('00000000-0000-0000-0000-00000a3d00b1');
insert into public.tenants (id, slug, board, name, status) values ('70000000-0000-0000-0000-00000000000a','adm-a','CBSE','Admissions A','active'),('70000000-0000-0000-0000-00000000000b','adm-b','CBSE','Admissions B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('70000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a3d00a1','principal','active'),
  ('70000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a3d00a2','admin_staff','active'),
  ('70000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a3d00a3','teacher','active'),
  ('70000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a3d00a4','admin_staff','active'),
  ('70000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000a3d00a5','admin_staff','active'),
  ('70000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000a3d00b1','principal','active');
insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier) values ('70000000-0000-0000-0000-00000000000a','admission_crm',true,'pro'),('70000000-0000-0000-0000-00000000000b','admission_crm',true,'pro') on conflict do nothing;
\set A '''70000000-0000-0000-0000-00000000000a'''
\set B '''70000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-00000a3d00a1'''
\set ED '''00000000-0000-0000-0000-00000a3d00a2'''
\set TE '''00000000-0000-0000-0000-00000a3d00a3'''
\set C1 '''00000000-0000-0000-0000-00000a3d00a4'''
\set C2 '''00000000-0000-0000-0000-00000a3d00a5'''
\set PB '''00000000-0000-0000-0000-00000a3d00b1'''

-- access control
select pg_temp.fails('teacher cannot create a lead', format($q$select public.admission_lead_create(%L,%L,'k1','{"parent_name":"Asha Rao","phone":"+919876500001","child_name":"Ira","class_applying":"Class 1"}'::jsonb)$q$, :A, :TE), 'P0403');
select pg_temp.fails('another school principal cannot create a lead here', format($q$select public.admission_lead_create(%L,%L,'k1','{"parent_name":"Asha Rao","phone":"+919876500001","child_name":"Ira","class_applying":"Class 1"}'::jsonb)$q$, :A, :PB), 'P0403');
select pg_temp.fails('a school without the add-on is refused', format($q$select public.admission_lead_create(%L,%L,'k1','{"parent_name":"Asha Rao","phone":"+919876500001","child_name":"Ira","class_applying":"Class 1"}'::jsonb)$q$, '70000000-0000-0000-0000-0000000000cc', :ED), 'P0403');

-- sources
select pg_temp.fails('only a principal manages lead sources', format($q$select public.admission_source_upsert(%L,%L,'walk_in','Walk-in','walk_in')$q$, :A, :ED), 'P0403');
select public.admission_source_upsert(:A, :PR, 'walk_in', 'Walk-in', 'walk_in') as src \gset
select pg_temp.ok('source created', (select count(*) = 1 from public.admission_lead_sources where tenant_id = :A::uuid and source_key = 'walk_in'));
select pg_temp.fails('source key must be a slug', format($q$select public.admission_source_upsert(%L,%L,'Bad Key!','x','other')$q$, :A, :PR), '23514');

-- counsellors: with none configured a lead stays unassigned, then least-loaded assignment
select public.admission_lead_create(:A, :ED, 'lead-1', '{"parent_name":"Asha Rao","phone":"+919876500001","child_name":"Ira","class_applying":"Class 1","source":"walk_in","email":"Asha@Example.com"}'::jsonb) as r1 \gset
select pg_temp.ok('lead created and unassigned without counsellors', (select (:'r1'::jsonb ->> 'created')::boolean and (select counsellor_id is null from public.admission_leads where id = (:'r1'::jsonb ->> 'lead_id')::uuid)));
select pg_temp.ok('email normalised to lower case, source linked', (select email = 'asha@example.com' and source_id is not null from public.admission_leads where id = (:'r1'::jsonb ->> 'lead_id')::uuid));
select public.admission_lead_create(:A, :ED, 'lead-1', '{"parent_name":"Asha Rao","phone":"+919876500001","child_name":"Ira","class_applying":"Class 1"}'::jsonb) as r1b \gset
select pg_temp.ok('same idempotency key returns the same lead', (select (:'r1b'::jsonb ->> 'lead_id') = (:'r1'::jsonb ->> 'lead_id') and not (:'r1b'::jsonb ->> 'created')::boolean));
select pg_temp.fails('bad phone refused', format($q$select public.admission_lead_create(%L,%L,'bad','{"parent_name":"X Y","phone":"12345","child_name":"Z","class_applying":"Class 1"}'::jsonb)$q$, :A, :ED), '23514');

select public.admission_counsellor_set(:A, :PR, :C1::uuid, true, 2);
select public.admission_counsellor_set(:A, :PR, :C2::uuid, true, 2);
select pg_temp.fails('only a principal changes the counsellor roster', format('select public.admission_counsellor_set(%L,%L,%L,true,5)', :A, :ED, :C1), 'P0403');
select pg_temp.fails('a teacher cannot be a counsellor', format('select public.admission_counsellor_set(%L,%L,%L,true,5)', :A, :PR, :TE), '22023');
select public.admission_lead_create(:A, :ED, 'lead-2', '{"parent_name":"Bina Shah","phone":"+919876500002","child_name":"Dev","class_applying":"Class 1"}'::jsonb) as r2 \gset
select public.admission_lead_create(:A, :ED, 'lead-3', '{"parent_name":"Chitra Nair","phone":"+919876500003","child_name":"Esha","class_applying":"Class 2"}'::jsonb) as r3 \gset
select pg_temp.ok('two new leads go to two different counsellors (least loaded)', (select count(distinct counsellor_id) = 2 from public.admission_leads where id in ((:'r2'::jsonb ->> 'lead_id')::uuid, (:'r3'::jsonb ->> 'lead_id')::uuid)));
select pg_temp.ok('every assignment is recorded', (select count(*) >= 2 from public.admission_lead_assignments where tenant_id = :A::uuid));
select pg_temp.ok('a first-call follow-up was scheduled', (select count(*) >= 1 from public.admission_followups where tenant_id = :A::uuid and lead_id = (:'r2'::jsonb ->> 'lead_id')::uuid));

-- duplicate detection: same phone, different idempotency key
select public.admission_lead_create(:A, :ED, 'lead-4', '{"parent_name":"Asha R","phone":"+919876500001","child_name":"Ira Rao","class_applying":"Class 1"}'::jsonb) as r4 \gset
select pg_temp.ok('a repeat phone number is flagged, not silently merged', (select count(*) = 1 from public.admission_lead_duplicates where tenant_id = :A::uuid and status = 'pending'));
select id as dup from public.admission_lead_duplicates where tenant_id = :A::uuid and status = 'pending' \gset
select pg_temp.fails('a teacher cannot resolve duplicates', format($q$select public.admission_duplicate_resolve(%L,%L,%L,'merged')$q$, :A, :TE, :'dup'), 'P0403');
select pg_temp.fails('an unknown decision is refused', format($q$select public.admission_duplicate_resolve(%L,%L,%L,'merge')$q$, :A, :ED, :'dup'), '22023');
select public.admission_duplicate_resolve(:A, :ED, :'dup'::uuid, 'merged');
select pg_temp.ok('merge keeps the older lead and points the newer at it', (select count(*) = 1 from public.admission_leads where tenant_id = :A::uuid and merged_into = (:'r1'::jsonb ->> 'lead_id')::uuid));
select pg_temp.ok('resolving twice is harmless', (select public.admission_duplicate_resolve(:A, :ED, :'dup'::uuid, 'merged') is not null));

-- reassignment, follow-ups, call logs
select public.admission_lead_assign(:A, :PR, (:'r3'::jsonb ->> 'lead_id')::uuid, :C1::uuid);
select pg_temp.ok('reassignment recorded', (select counsellor_id = :C1::uuid from public.admission_leads where id = (:'r3'::jsonb ->> 'lead_id')::uuid));
select pg_temp.fails('cannot assign to a teacher', format('select public.admission_lead_assign(%L,%L,%L,%L)', :A, :PR, (:'r3'::jsonb ->> 'lead_id'), :TE), '22023');
select public.admission_followup_create(:A, :ED, (:'r3'::jsonb ->> 'lead_id')::uuid, 'call', 'Call about fees', now() + interval '1 day') as fu \gset
select public.admission_followup_complete(:A, :ED, :'fu'::uuid, 'Spoke to parent');
select pg_temp.ok('follow-up completed', (select status = 'done' from public.admission_followups where id = :'fu'::uuid));
select pg_temp.ok('completing again keeps the first outcome', (select public.admission_followup_complete(:A, :ED, :'fu'::uuid, 'Other') = 'done' and (select outcome = 'Spoke to parent' from public.admission_followups where id = :'fu'::uuid)));
select public.admission_call_log_add(:A, :ED, (:'r3'::jsonb ->> 'lead_id')::uuid, '{"direction":"outbound","outcome":"connected","duration_s":120,"notes":"Interested in a visit"}'::jsonb);
select pg_temp.fails('call logs cannot be edited', format($q$update public.admission_call_logs set notes = 'changed' where tenant_id = %L$q$, :A), '42501');
select pg_temp.fails('call logs cannot be deleted', format($q$delete from public.admission_call_logs where tenant_id = %L$q$, :A), '42501');
select pg_temp.fails('assignment history cannot be edited', format($q$update public.admission_lead_assignments set method = 'manual' where tenant_id = %L$q$, :A), '42501');

-- mark lost needs a reason
select pg_temp.fails('lost needs a reason', format('select public.admission_lead_mark_lost(%L,%L,%L,%L)', :A, :ED, (:'r3'::jsonb ->> 'lead_id'), ''), '22023');
select public.admission_lead_mark_lost(:A, :ED, (:'r3'::jsonb ->> 'lead_id')::uuid, 'Joined another school');
select pg_temp.ok('lead marked lost with a reason', (select stage = 'lost' and lost_reason = 'Joined another school' from public.admission_leads where id = (:'r3'::jsonb ->> 'lead_id')::uuid));

-- listing and detail are tenant scoped
select pg_temp.ok('list returns this school only', (select jsonb_array_length(public.admission_lead_list(:A, '{}'::jsonb, 50, 0) -> 'items') >= 3));
select pg_temp.ok('another school sees none of our leads', (select jsonb_array_length(public.admission_lead_list(:B, '{}'::jsonb, 50, 0) -> 'items') = 0));
select pg_temp.ok('another school cannot read our lead by id (nothing returned)', public.admission_lead_get(:B, (:'r1'::jsonb ->> 'lead_id')::uuid) is null);
select pg_temp.ok('our school can read it with its history', public.admission_lead_get(:A, (:'r1'::jsonb ->> 'lead_id')::uuid) ? 'history');

-- RLS: a signed-in user reads nothing directly from the new tables unless staff of that school; never writes
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000a3d00b1', false);
select pg_temp.ok('other school principal reads zero of our leads through RLS', (select count(*) = 0 from public.admission_leads where tenant_id = '70000000-0000-0000-0000-00000000000a'));
select pg_temp.ok('other school principal reads zero call logs', (select count(*) = 0 from public.admission_call_logs));
select pg_temp.fails('a signed-in user cannot write assignments directly', $q$insert into public.admission_lead_assignments (tenant_id, lead_id, to_user_id, method) values ('70000000-0000-0000-0000-00000000000b', gen_random_uuid(), gen_random_uuid(), 'manual')$q$, '42501');
reset role;
set role anon;
select pg_temp.fails('anon cannot call the lead RPCs', format('select public.admission_lead_list(%L,%L,5,0)', :A, '{}'), '42501');
reset role;
select 'MODULE 2 LEADS DB TESTS PASSED';
