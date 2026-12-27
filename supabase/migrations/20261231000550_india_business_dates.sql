-- School business dates follow India time, not the database's UTC day.
-- Every school is in India: between 00:00 and 05:30 IST the UTC day is still yesterday, so due dates, roll calls,
-- eligibility and report ranges were a day out. Stored timestamps stay UTC; only the derived calendar day changes.
-- The objects are listed by name; the migration stops if a listed function no longer contains a UTC-day expression.
-- A campus may record another timezone; these business dates do not follow it yet.

create or replace function private.india_day_rewrite(p_sql text) returns text language sql immutable set search_path = '' as $f$
  select
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(p_sql,
      $a$(v_asof + 1)::timestamptz$a$, $b$(v_asof + 1)::timestamp at time zone 'Asia/Kolkata'$b$),
      $a$(p_as_of - 2 * v_w)::timestamptz$a$, $b$(p_as_of - 2 * v_w)::timestamp at time zone 'Asia/Kolkata'$b$),
      $a$pl.valid_from <= current_date and (pl.valid_to is null or pl.valid_to >= current_date)$a$,
      $b$pl.valid_from <= (now() at time zone ''Asia/Kolkata'')::date and (pl.valid_to is null or pl.valid_to >= (now() at time zone ''Asia/Kolkata'')::date)$b$),
      $a$date_trunc('day', now() at time zone 'utc') at time zone 'utc'$a$, $b$date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'$b$),
      $a$(now() - interval '90 days')::date$a$, $b$((now() - interval '90 days') at time zone 'Asia/Kolkata')::date$b$),
      $a$(now())::date$a$, $b$(now() at time zone 'Asia/Kolkata')::date$b$),
      $a$)::date)::timestamptz; v_to timestamptz := (coalesce((p->>'to')::date, (now() at time zone 'Asia/Kolkata')::date) + 1)::timestamptz$a$,
      $b$)::date)::timestamp at time zone 'Asia/Kolkata'; v_to timestamptz := (coalesce((p->>'to')::date, (now() at time zone 'Asia/Kolkata')::date) + 1)::timestamp at time zone 'Asia/Kolkata'$b$),
      $a$v_from timestamptz := p_from::timestamptz; v_to timestamptz := (p_to + 1)::timestamptz$a$,
      $b$v_from timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; v_to timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata'$b$),
      $a$to_char(now(), 'YY$a$, $b$to_char(now() at time zone 'Asia/Kolkata', 'YY$b$),
      $a$date_trunc('week', t.created_at)$a$, $b$date_trunc('week', t.created_at at time zone 'Asia/Kolkata')$b$),
    'date_trunc\(''month'', h\.created_at\)', $b$date_trunc('month', h.created_at at time zone 'Asia/Kolkata')$b$, 'g'),
    '\m((?:[a-z_][a-z0-9_]*\.)?(?:[a-z0-9_]*_at|p_now))::date\M', $b$(\1 at time zone 'Asia/Kolkata')::date$b$, 'gi'),
    '\mcurrent_date\M', $b$((now() at time zone 'Asia/Kolkata')::date)$b$, 'gi'),
    '\(\(\(now\(\) at time zone ''Asia/Kolkata''\)::date\)\)', $b$((now() at time zone 'Asia/Kolkata')::date)$b$, 'g')
$f$;

do $mig$
declare
  v_name text; v_old text; v_new text;
  v_functions text[] := array[
    'activities_event_status_v1(uuid,uuid,uuid,text)',
    'add_rec_talent_pool(uuid,uuid,uuid,uuid,text[],text)',
    'ai_knowledge_chunks(uuid,text[])',
    'ai_usage_summary(uuid,uuid,timestamp with time zone,timestamp with time zone)',
    'alu_report_v1(uuid,uuid,text,jsonb)',
    'alu_staff_assign_v1(uuid,uuid,uuid,text,uuid,date)',
    'alu_staff_end_v1(uuid,uuid,uuid)',
    'caf_staff_end_v1(uuid,uuid,uuid)',
    'campus_quality_alerts_v1(uuid,uuid,timestamp with time zone)',
    'campus_request_decide_v1(uuid,uuid,uuid,boolean,text,timestamp with time zone)',
    'campus_set_status_v1(uuid,uuid,uuid,text,text,timestamp with time zone)',
    'check_fam_pickup(uuid,uuid,uuid,uuid,uuid,boolean)',
    'create_rec_offer(uuid,uuid,uuid,jsonb,text,date)',
    'expire_fam_custody_orders(uuid,uuid)',
    'ext_dashboard_v1(uuid,uuid,uuid)',
    'ext_family_overview_v1(uuid,uuid)',
    'ext_safe_accommodations_v1(uuid,uuid,uuid)',
    'facility_report_v1(uuid,uuid,jsonb)',
    'facility_wo_transition_v1(uuid,uuid,uuid,text,jsonb)',
    'fam_family_report(uuid,uuid,integer)',
    'fam_intel_feed(uuid,uuid,date,integer)',
    'fee_record_payment_v2(uuid,uuid,bigint,payment_method,text,uuid,text,text,text,text,date,uuid)',
    'fee_set_promise(uuid,uuid,date,text)',
    'fin_revenue_data(uuid,date,date,date)',
    'fin_scan_data(uuid,date)',
    'fin_vendor_perf_data(uuid,uuid)',
    'hdk_report_v1(uuid,uuid,text,jsonb)',
    'hst_check_in_v1(uuid,uuid,uuid)',
    'hst_check_out_v1(uuid,uuid,uuid,text)',
    'hst_mess_roster_v1(uuid,uuid,uuid,date)',
    'hst_offer_v1(uuid,uuid,uuid,uuid,date,date,integer)',
    'hst_report_v1(uuid,uuid,text,jsonb)',
    'hst_staff_end_v1(uuid,uuid,uuid)',
    'hst_structure_v1(uuid,uuid,uuid)',
    'hst_transfer_decide_v1(uuid,uuid,uuid,boolean,text)',
    'library_audit_list_v1(uuid,uuid,jsonb)',
    'library_book_campus_set_v1(uuid,uuid,uuid,uuid)',
    'library_dashboard_v1(uuid,uuid,uuid)',
    'library_digital_access_v1(uuid,uuid,uuid)',
    'library_digital_v1(uuid,uuid,uuid)',
    'library_issue_v1(uuid,uuid,uuid,text,uuid,uuid,text,date,text,uuid,integer)',
    'library_loan_purge_v1(uuid,uuid,uuid,text)',
    'library_loans_v1(uuid,uuid,text,boolean,text,uuid,uuid,integer,integer)',
    'library_member_v1(uuid,uuid,text,uuid)',
    'library_members_v1(uuid,uuid,text,text,uuid,integer,integer)',
    'library_renew_v1(uuid,uuid,uuid,text)',
    'library_report_v1(uuid,uuid,text,date,date,uuid)',
    'library_reservation_create_v1(uuid,uuid,uuid,text,uuid,uuid,date,text)',
    'library_return_v1(uuid,uuid,uuid,text,date,bigint,integer,bigint,boolean,bigint)',
    'medical_report_v1(uuid,uuid,jsonb)',
    'ops_feed(uuid,text,date,integer,jsonb)',
    'private.alu_can(uuid,uuid,uuid,text)',
    'private.caf_can(uuid,uuid,uuid,text)',
    'private.caf_hostel_resident(uuid,uuid,uuid,date)',
    'private.campus_metrics(uuid,timestamp with time zone)',
    'private.cmp_cov(uuid,uuid,uuid)',
    'private.cmp_no(uuid,text,text,text)',
    'private.cmp_obl_gaps(uuid,uuid)',
    'private.exam_evaluate_core(uuid,uuid,uuid)',
    'private.fam_recompute_access_state(uuid,uuid)',
    'private.fam_restricted(uuid,uuid,uuid,text[],text)',
    'private.hst_bill(uuid,uuid)',
    'private.hst_can(uuid,uuid,uuid,text)',
    'private.library_borrower_campus_check(uuid,uuid,uuid,uuid)',
    'private.library_promote_waitlist_v1(uuid,uuid)',
    'private.library_self_campuses(uuid,uuid)',
    'private.m24_dpdp_consent_trigger()',
    'private.m24_student_campus(uuid,uuid)',
    'private.mc_audit_trust_denied(uuid,uuid,timestamp with time zone)',
    'private.mc_grants_overlap_safe(uuid,uuid,uuid,uuid[],integer,timestamp with time zone)',
    'private.unplaced_metrics(uuid,timestamp with time zone)',
    'rec_time_to_hire(uuid,date,date)',
    'rec_vacancy_status(uuid)',
    'record_rec_consent(uuid,uuid,uuid,text,boolean,text,text)',
    'register_rec_candidate(uuid,uuid,text,text,text,text,numeric,text,uuid,text,boolean,boolean,text)',
    'release_rec_offer(uuid,uuid,uuid,text,text)',
    'request_fam_pickup_person(uuid,uuid,uuid,text,text,text,text,text,text,date,date)',
    'run_rec_retention(uuid,uuid,boolean)',
    'site_attribution_report(uuid,uuid,date,date)',
    'site_form_receive(uuid,text,text,jsonb,jsonb,jsonb,jsonb,text,text,text,boolean,integer,text)',
    'transport_allocate_seat(uuid,uuid,uuid,boolean)',
    'transport_assignment_upsert(uuid,uuid,jsonb,uuid)',
    'transport_boarding_record(uuid,uuid,uuid,uuid,uuid,text)',
    'transport_check_no_dues(uuid,uuid,uuid)',
    'transport_parent_summary(uuid,uuid)',
    'transport_record_fuel_log(uuid,uuid,uuid,date,text,numeric,bigint,numeric,text,text,text)',
    'transport_record_maintenance(uuid,uuid,uuid,text,text,text,bigint,numeric,date,date,date,text,text,text)',
    'transport_trip_start(uuid,uuid,jsonb)'
  ];
begin
  foreach v_name in array v_functions loop
    v_old := pg_get_functiondef(v_name::regprocedure);
    v_new := private.india_day_rewrite(v_old);
    if v_new = v_old then raise exception 'no UTC business date found in %', v_name; end if;
    execute v_new;
  end loop;
end
$mig$;

alter table public.alu_staff alter column valid_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.asset_maintenance_logs alter column reported_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.caf_staff alter column valid_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.fac_costs alter column cost_date set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.fac_service_records alter column visit_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.fam_pickup_authorizations alter column valid_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.hst_staff alter column valid_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.itm_assignments alter column issued_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.itm_installs alter column installed_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.itm_readiness alter column checked_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.library_loans alter column issued_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.med_consents alter column valid_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.med_medications alter column starts_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.student_transport_assignments alter column effective_from set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.sup_progress alter column recorded_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.transport_fuel_logs alter column fueled_on set default ((now() at time zone 'Asia/Kolkata')::date);
alter table public.transport_maintenance_logs alter column started_on set default ((now() at time zone 'Asia/Kolkata')::date);

do $mig$
declare r record;
begin
  for r in select schemaname, tablename, policyname, qual, with_check from pg_policies
    where (schemaname, tablename, policyname) in (
      ('public', 'school_knowledge_chunks', 'school_knowledge_chunks_select_family'),
      ('public', 'school_knowledge_chunks', 'school_knowledge_chunks_select_staff'),
      ('public', 'school_knowledge_docs', 'school_knowledge_docs_select_family'),
      ('public', 'school_knowledge_docs', 'school_knowledge_docs_select_staff'),
      ('public', 'transport_boarding_events', 'transport_boarding_events_select'),
      ('public', 'transport_notices', 'transport_notices_select'),
      ('public', 'transport_routes', 'transport_routes_select'),
      ('public', 'transport_stops', 'transport_stops_select'),
      ('public', 'transport_trips', 'transport_trips_select')
    ) loop
    execute format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
      || case when r.qual is null then '' else ' using (' || private.india_day_rewrite(r.qual) || ')' end
      || case when r.with_check is null then '' else ' with check (' || private.india_day_rewrite(r.with_check) || ')' end;
  end loop;
  execute format('create or replace view public.pulse_attendance_anomalies %s as %s', coalesce((select 'with (' || array_to_string(reloptions, ', ') || ')' from pg_class where oid = 'public.pulse_attendance_anomalies'::regclass), ''), private.india_day_rewrite(pg_get_viewdef('public.pulse_attendance_anomalies'::regclass, true)));
  execute format('create or replace view public.pulse_expiring_documents %s as %s', coalesce((select 'with (' || array_to_string(reloptions, ', ') || ')' from pg_class where oid = 'public.pulse_expiring_documents'::regclass), ''), private.india_day_rewrite(pg_get_viewdef('public.pulse_expiring_documents'::regclass, true)));
  execute format('create or replace view public.pulse_fee_aging %s as %s', coalesce((select 'with (' || array_to_string(reloptions, ', ') || ')' from pg_class where oid = 'public.pulse_fee_aging'::regclass), ''), private.india_day_rewrite(pg_get_viewdef('public.pulse_fee_aging'::regclass, true)));
end
$mig$;

drop function private.india_day_rewrite(text);
