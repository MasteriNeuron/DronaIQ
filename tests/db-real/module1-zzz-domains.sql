-- Final batch 3 (slice 2E): custom-domain lifecycle, ownership, TLS monitoring, canonical host. Real PostgreSQL.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns void language plpgsql as $$ begin
  if p_cond is not true then raise exception 'FAIL: %', p_name; end if; raise notice 'PASS: %', p_name; end $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
declare s text; begin
  begin execute p_sql; exception when others then get stacked diagnostics s = returned_sqlstate;
    if s = p_state then raise notice 'PASS: %', p_name; return; end if; raise exception 'FAIL: % (got SQLSTATE %)', p_name, s; end;
  raise exception 'FAIL: % (no error raised)', p_name; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000006a1'),('00000000-0000-0000-0000-0000000006a2'),('00000000-0000-0000-0000-0000000006b1');
insert into public.tenants (id, slug, board, name, status) values ('64000000-0000-0000-0000-00000000000a','dm-a','CBSE','Domains A','active'),('64000000-0000-0000-0000-00000000000b','dm-b','CBSE','Domains B','active');
insert into public.tenant_memberships (tenant_id, user_id, role, status) values
  ('64000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000006a1','principal','active'),
  ('64000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000006a2','admin_staff','active'),
  ('64000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000006b1','principal','active');
\set A '''64000000-0000-0000-0000-00000000000a'''
\set B '''64000000-0000-0000-0000-00000000000b'''
\set PR '''00000000-0000-0000-0000-0000000006a1'''
\set ED '''00000000-0000-0000-0000-0000000006a2'''
\set PB '''00000000-0000-0000-0000-0000000006b1'''

-- 1. registration
select public.site_domain_register(:PR, :A, 'Www.Alpha-School.edu.in.') as r1 \gset
select (:'r1'::jsonb ->> 'id')::uuid as d1 \gset
select pg_temp.ok('a domain is registered lower-cased with TXT instructions', (:'r1'::jsonb ->> 'hostname') = 'www.alpha-school.edu.in' and (:'r1'::jsonb ->> 'status') = 'pending_verification'
  and (:'r1'::jsonb ->> 'txt_name') = '_dronaiq-verify.www.alpha-school.edu.in' and (:'r1'::jsonb ->> 'txt_value') like 'dronaiq-site-verification=%');
select pg_temp.ok('registering again returns the same claim', (public.site_domain_register(:PR, :A, 'www.alpha-school.edu.in') ->> 'id') = :'d1');
select pg_temp.fails('an editor cannot register a domain', format('select public.site_domain_register(%L,%L,%L)', :ED, :A, 'edit.example.in'), '42501');
select pg_temp.fails('a platform subdomain is refused', format('select public.site_domain_register(%L,%L,%L)', :PR, :A, 'x.dronaiq.in'), '22023');
select pg_temp.fails('an address that is not a name is refused', format('select public.site_domain_register(%L,%L,%L)', :PR, :A, '10.0.0.1'), '22023');
select pg_temp.fails('a single label is refused', format('select public.site_domain_register(%L,%L,%L)', :PR, :A, 'localhost'), '22023');
select pg_temp.fails('a reserved suffix is refused', format('select public.site_domain_register(%L,%L,%L)', :PR, :A, 'school.internal'), '22023');
select pg_temp.fails('a stranger cannot read the list', format('select public.site_domain_list(%L,%L)', :PB, :A), '42501');
select pg_temp.ok('the list shows verification instructions only while pending', (public.site_domain_list(:ED, :A) -> 0 ->> 'txt_value') is not null);
select pg_temp.ok('nothing is served before verification', (select count(*) from public.site_domain_resolve('www.alpha-school.edu.in')) = 0 and (select custom_domain from public.tenants where id = :A) is null);

-- 2. a competing claim proves nothing; the first proof wins
select (public.site_domain_register(:PB, :B, 'www.alpha-school.edu.in') ->> 'id')::uuid as b1 \gset
select pg_temp.ok('another school may also claim the name (a claim proves nothing)', :'b1' is not null);
select public.site_domain_apply_check(:'d1', true, null, null, null, null) as s1 \gset
select pg_temp.ok('the school that proves ownership first holds the name', :'s1' = 'verified');
select public.site_domain_apply_check(:'b1', true, true, null, null, null) as bres \gset
select pg_temp.ok('the other claim cannot be verified any more', :'bres' = 'pending_verification'
  and (select last_error from public.site_domains where id = :'b1') = 'domain_in_use');
select pg_temp.fails('and a retry of the other claim is refused while the name is held', format('select public.site_domain_retry(%L,%L,%L)', :PB, :B, :'b1'), '23505');

-- 3. routing, then certificate
select public.site_domain_apply_check(:'d1', null, false, null, null, null) as r_wr \gset
select pg_temp.ok('wrong routing keeps it at verified with a reason', :'r_wr' = 'verified' and (select last_error from public.site_domains where id = :'d1') = 'routing_wrong');
select pg_temp.ok('routing ok moves to certificate pending', public.site_domain_apply_check(:'d1', null, true, null, null, null) = 'tls_pending');
select public.site_domain_apply_check(:'d1', null, true, 'unavailable', null, null) as r_un \gset
select pg_temp.ok('an unavailable certificate provider keeps it out of service, with a reason', :'r_un' = 'tls_pending'
  and (select last_error from public.site_domains where id = :'d1') = 'tls_provider_unavailable' and (select custom_domain from public.tenants where id = :A) is null);
select public.site_domain_apply_check(:'d1', null, true, 'issued', now() + interval '80 days', null) as r_is \gset
select pg_temp.ok('an issued certificate activates it, makes it the main address and drives the router columns',
  :'r_is' = 'active'
  and (select is_primary from public.site_domains where id = :'d1') is true
  and (select custom_domain from public.tenants where id = :A) = 'www.alpha-school.edu.in' and (select custom_domain_verified_at from public.tenants where id = :A) is not null);
select pg_temp.ok('the router decision serves the main address', (select is_primary and primary_hostname = hostname and slug = 'dm-a' from public.site_domain_resolve('WWW.alpha-school.edu.in')));
select pg_temp.ok('each change queued one event with a distinct key', (select count(*) from public.domain_events where tenant_id = :A and event_type = 'website.domain.status_changed') = 3
  and (select count(distinct idempotency_key) from public.domain_events where tenant_id = :A and event_type = 'website.domain.status_changed') = 3);
select pg_temp.ok('every change is in the history', (select count(*) from public.site_domain_events where domain_id = :'d1') = 4);
select pg_temp.fails('history cannot be changed', format('update public.site_domain_events set reason = %L where domain_id = %L', 'x', :'d1'), '55000');

-- 4. a second address redirects to the main one; the main address can be changed
select (public.site_domain_register(:PR, :A, 'alpha-school.edu.in') ->> 'id')::uuid as d2 \gset
select public.site_domain_apply_check(:'d2', true, null, null, null, null);
select public.site_domain_apply_check(:'d2', null, true, null, null, null);
select public.site_domain_apply_check(:'d2', null, true, 'issued', now() + interval '80 days', null);
select pg_temp.ok('the second address is active but not the main one, and points visitors to the main address', (select not is_primary and primary_hostname = 'www.alpha-school.edu.in' from public.site_domain_resolve('alpha-school.edu.in'))
  and (select custom_domain from public.tenants where id = :A) = 'www.alpha-school.edu.in');
select public.site_domain_set_primary(:PR, :A, :'d2');
select pg_temp.ok('the principal can switch the main address', (select custom_domain from public.tenants where id = :A) = 'alpha-school.edu.in' and (select count(*) from public.site_domains where tenant_id = :A and is_primary) = 1);
select pg_temp.fails('an editor cannot switch it', format('select public.site_domain_set_primary(%L,%L,%L)', :ED, :A, :'d1'), '42501');
select pg_temp.fails('only an active domain can be the main address', format('select public.site_domain_set_primary(%L,%L,%L)', :PR, :A, :'b1'), 'P0404');

-- 5. drift: three bad rounds suspend a live domain, one does not
select public.site_domain_apply_check(:'d1', false, null, null, null, null) as bad1 \gset
select public.site_domain_apply_check(:'d1', null, false, null, null, null) as bad2 \gset
select pg_temp.ok('two bad rounds keep it in service', :'bad1' = 'active' and :'bad2' = 'active');
select public.site_domain_apply_check(:'d1', true, true, null, null, null) as good \gset
select pg_temp.ok('a good round resets the count', :'good' = 'active' and (select fail_streak from public.site_domains where id = :'d1') = 0);
select public.site_domain_apply_check(:'d1', false, null, null, null, null); select public.site_domain_apply_check(:'d1', false, null, null, null, null);
select public.site_domain_apply_check(:'d1', false, null, null, null, null) as sus \gset
select pg_temp.ok('three bad rounds in a row suspend it', :'sus' = 'suspended' and (select count(*) from public.site_domain_resolve('www.alpha-school.edu.in')) = 0);
select pg_temp.ok('the school keeps its other live address as the main address', (select custom_domain from public.tenants where id = :A) = 'alpha-school.edu.in');
-- safe recovery: back to proving ownership, one retry a minute
select public.site_domain_retry(:PR, :A, :'d1') as rt \gset
select pg_temp.ok('retry sends a suspended domain back to ownership checking', :'rt' = 'pending_verification');
select pg_temp.fails('retry is rate limited', format('select public.site_domain_retry(%L,%L,%L)', :PR, :A, :'d1'), '55000');
select pg_temp.fails('another school cannot retry it', format('select public.site_domain_retry(%L,%L,%L)', :PB, :B, :'d1'), 'P0404');
select public.site_domain_apply_check(:'d1', true, true, null, null, null);
select public.site_domain_apply_check(:'d1', null, true, null, null, null);
select public.site_domain_apply_check(:'d1', null, true, 'issued', now() + interval '85 days', null) as r_ag \gset
select pg_temp.ok('and it can go live again', :'r_ag' = 'active');

-- 6. certificate monitoring
update public.site_domains set tls_expires_at = now() + interval '10 days' where id = :'d1';
select public.site_domain_apply_check(:'d1', true, true, null, null, null) as ren \gset
select pg_temp.ok('a certificate near expiry marks renewal due and stays in service', :'ren' = 'active' and (select renewal_due from public.site_domains where id = :'d1') is true);
select public.site_domain_apply_check(:'d1', true, true, 'issued', now() + interval '88 days', null) as ren2 \gset
select pg_temp.ok('a renewed certificate clears it', (select not renewal_due and tls_expires_at > now() + interval '80 days' from public.site_domains where id = :'d1'));
update public.site_domains set tls_expires_at = now() - interval '1 day' where id = :'d1';
select public.site_domain_apply_check(:'d1', true, true, null, null, null) as exp \gset
select pg_temp.ok('an expired certificate takes the domain out of service with a reason', :'exp' = 'tls_failed' and (select last_error from public.site_domains where id = :'d1') = 'tls_expired'
  and (select count(*) from public.site_domain_resolve('www.alpha-school.edu.in')) = 0);
update public.site_domains set retry_at = now() - interval '2 minutes' where id = :'d1';
select public.site_domain_retry(:PR, :A, :'d1') as r_tp \gset
select pg_temp.ok('a failed certificate can be retried from the certificate step', :'r_tp' = 'tls_pending');

-- 7. unproven claims lapse; the checker leases work
select public.site_domain_register(:PR, :A, 'lapse.example.in') as lp \gset
update public.site_domains set expires_at = now() - interval '1 day' where hostname = 'lapse.example.in';
select public.site_domain_expire_pending(100) as nexp \gset
select pg_temp.ok('an unproven claim expires', :nexp = 1 and (select status from public.site_domains where hostname = 'lapse.example.in') = 'expired');
update public.site_domains set next_check_at = now() - interval '1 minute' where tenant_id = :A and status in ('active', 'tls_pending');
select count(*) as c1 from public.site_domain_claim_due(50) \gset
select count(*) as c2 from public.site_domain_claim_due(50) where tenant_id = :A \gset
select pg_temp.ok('due domains are leased once', :c1 >= 1 and :c2 = 0);

-- 8. removal frees the name
select pg_temp.fails('another school cannot remove it', format('select public.site_domain_remove(%L,%L,%L,%L)', :PB, :B, :'d1', 'x'), 'P0404');
select public.site_domain_remove(:PR, :A, :'d2', 'moving to a new address');
select pg_temp.ok('removing the main address clears the school''s custom host', (select custom_domain from public.tenants where id = :A) is null and (select status from public.site_domains where id = :'d2') = 'removed');
select public.site_domain_remove(:PR, :A, :'d1', 'closed');
select public.site_domain_apply_check(:'b1', true, null, null, null, null) as bv \gset
select pg_temp.ok('after removal the other school can prove ownership', :'bv' = 'verified');
select pg_temp.ok('the health summary is readable by editors', (public.site_domain_health(:ED, :A) -> 'by_status') is not null);

-- 9. privileges
set role anon;
select pg_temp.fails('anon cannot read domains', 'select count(*) from public.site_domains', '42501');
select pg_temp.fails('anon cannot resolve hosts', $q$select * from public.site_domain_resolve('x.example.in')$q$, '42501');
reset role;
set role authenticated;
select pg_temp.fails('a signed-in user cannot apply checks', format('select public.site_domain_apply_check(%L, true, true, null, null, null)', :'d1'), '42501');
reset role;

\echo ALL DOMAIN DB TESTS PASSED
