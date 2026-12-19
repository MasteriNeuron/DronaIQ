#!/bin/bash
# Module 2 concurrency: real parallel connections against one database. Run after run.sh (uses the fixtures that module2-admissions-2-pipeline.sql leaves behind).
# Each check prints "(expect N): value"; any other value is a defect.
set -e; DB=${1:-m2_test}; P="psql -d $DB -v ON_ERROR_STOP=0 -qtA"
A=80000000-0000-0000-0000-00000000000a; S=81000000-0000-0000-0000-00000000000a; K2=82000000-0000-0000-0000-00000000000b
ED=00000000-0000-0000-0000-00000a4d00a2; ED2=00000000-0000-0000-0000-00000a4d00a4; PR=00000000-0000-0000-0000-00000a4d00a1; PR2=00000000-0000-0000-0000-00000a4d00a5
$P -f /dev/stdin >/dev/null <<SQL
create or replace function public.zz_m2_mkapp(p_tag text, p_class uuid) returns uuid language plpgsql as \$\$
declare t uuid := '$A'; ed uuid := '$ED'; ed2 uuid := '$ED2'; s uuid := '$S'; l uuid; a uuid; rq uuid;
begin
  l := (public.admission_lead_create(t, ed, 'zz-' || p_tag, jsonb_build_object('parent_name','Parent ' || p_tag,'phone','+9198760' || lpad((abs(hashtext(p_tag)) % 100000)::text, 5, '0'),'child_name','Child ' || p_tag,'class_applying','Class 2')) ->> 'lead_id')::uuid;
  a := (public.admission_application_start(t, ed, l, s, p_class) ->> 'application_id')::uuid;
  perform public.admission_application_save(t, ed, a, jsonb_build_object('applicant', jsonb_build_object('full_name','Child ' || p_tag,'dob','2020-06-01'),
    'guardians','[{"relationship":"mother","full_name":"Mother","phone":"+919876522222","email":"m@example.com","is_primary":true}]'::jsonb,'answers','{"dob":"2020-06-01"}'::jsonb));
  perform public.admission_application_submit(t, ed, a);
  perform public.admission_docs_generate(t, ed, a);
  select d.requirement_id into rq from public.admission_application_documents d where d.tenant_id = t and d.application_id = a limit 1;
  perform public.admission_doc_attach(t, ed, a, rq, gen_random_uuid());
  perform public.admission_doc_verify(t, ed2, a, rq, true);
  perform public.admission_application_transition(t, ed, a, 'under_review');
  perform public.admission_application_transition(t, ed, a, 'shortlisted');
  return a;
end \$\$;
SQL
# --- 1. the last seat: six shortlisted applicants, one seat, six parallel offers -> exactly one open offer
$P -c "select public.admission_seats_set('$A','$PR','$S','$K2','general',1)" >/dev/null
APPS=$($P -c "select public.zz_m2_mkapp('race'||g, '$K2') from generate_series(1,6) g")
for id in $APPS; do ( $P -c "select public.admission_offer_make('$A','$ED','$id','general')" >/dev/null 2>&1 ) & done; wait
echo "open offers for one seat (expect 1): $($P -c "select count(*) from public.admission_offers o join public.admission_applications a on a.id=o.application_id where o.tenant_id='$A' and a.target_class_id='$K2' and o.status in ('offered','accepted')")"
echo "seats held never exceed the matrix (expect t): $($P -c "select count(*) <= 1 from public.admission_offers o join public.admission_applications a on a.id=o.application_id where o.tenant_id='$A' and a.target_class_id='$K2' and o.status in ('offered','accepted','enrolled')")"
WIN=$($P -c "select o.application_id from public.admission_offers o join public.admission_applications a on a.id=o.application_id where o.tenant_id='$A' and a.target_class_id='$K2' and o.status='offered' limit 1")
# --- 2. one application per enquiry and session under parallel starts
L=$($P -c "select (public.admission_lead_create('$A','$ED','zz-dup','{\"parent_name\":\"Dup Parent\",\"phone\":\"+919876033333\",\"child_name\":\"Dup\",\"class_applying\":\"Class 2\"}'::jsonb)->>'lead_id')")
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_application_start('$A','$ED','$L','$S','$K2')" >/dev/null 2>&1 ) & done; wait
echo "applications for one enquiry (expect 1): $($P -c "select count(*) from public.admission_applications where enquiry_id='$L'")"
# --- 3. parallel lead capture with one idempotency key creates one enquiry
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_lead_create('$A','$ED','zz-same-key','{\"parent_name\":\"Same Key\",\"phone\":\"+919876044444\",\"child_name\":\"Same\",\"class_applying\":\"Class 2\"}'::jsonb)" >/dev/null 2>&1 ) & done; wait
echo "enquiries from one idempotency key (expect 1): $($P -c "select count(*) from public.admission_leads where tenant_id='$A' and parent_name='Same Key'")"
# --- 4. fee: the same payment reported by six workers settles once; different payments cannot both settle one charge
CH=$($P -c "select (public.admission_fee_charge_create('$A','$ED','$WIN','zz-fee')->>'charge_id')")
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_fee_payment_verified('$A','$CH','pay_ZZ1',50000)" >/dev/null 2>&1 ) & done; wait
echo "charge settled (expect paid): $($P -c "select status from public.admission_fee_charges where id='$CH'")"
echo "application fee audit rows for the charge (expect 1): $($P -c "select count(*) from public.dpdp_audit_logs where tenant_id='$A' and action='admission.fee.paid' and resource_id='$CH'")"
W2=$($P -c "select public.zz_m2_mkapp('feerace', '$K2')")
CH2=$($P -c "select (public.admission_fee_charge_create('$A','$ED','$W2','zz-fee2')->>'charge_id')")
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_fee_payment_verified('$A','$CH2','pay_ZZ_$i',50000)" >/dev/null 2>&1 ) & done; wait
echo "distinct payment references accepted for one charge (expect 1): $($P -c "select count(distinct fee_payment_ref) from public.admission_applications where id='$W2' and fee_payment_ref is not null")"
# --- 5. approvals: parallel decisions on one request change it once
AP=$($P -c "select (public.admission_approval_request('$A','$ED','$WIN','approve_admission','race')->>'approval_id')")
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_approval_decide('$A','$PR2','$AP',true)" >/dev/null 2>&1 ) & done; wait
echo "approval decisions recorded (expect 1): $($P -c "select count(*) from public.dpdp_audit_logs where tenant_id='$A' and action like 'admission.approval.%' and resource_id='$AP' and action <> 'admission.approval.requested'")"
# --- 6. hand-off: accept, approve once, claim in parallel -> exactly one worker gets it
$P -c "select public.admission_offer_respond('$A','$ED','$WIN',true)" >/dev/null
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_enrolment_approve('$A','$PR','$WIN','$AP')" >/dev/null 2>&1 ) & done; wait
echo "hand-offs queued for one application (expect 1): $($P -c "select count(*) from public.admission_handoffs where application_id='$WIN'")"
OUT=$(mktemp -d)
for i in 1 2 3 4 5 6; do ( $P -c "select jsonb_array_length(public.admission_handoff_claim(10,120))" > $OUT/$i 2>/dev/null ) & done; wait
echo "hand-offs claimed across six workers (expect 1): $(cat $OUT/* | paste -sd+ | bc)"
H=$($P -c "select id from public.admission_handoffs where application_id='$WIN'")
SID=$(cat /proc/sys/kernel/random/uuid)
$P -c "insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('$SID','$A','ADM-RACE-1','Race Student','Class 2')" >/dev/null
for i in 1 2 3 4 5 6; do ( $P -c "select public.admission_handoff_complete('$A','$H','$SID')" >/dev/null 2>&1 ) & done; wait
echo "application enrolled once (expect enrolled): $($P -c "select status from public.admission_applications where id='$WIN'")"
echo "confirmed hand-offs (expect 1): $($P -c "select count(*) from public.admission_handoffs where application_id='$WIN' and status='confirmed'")"
# --- 7. messages: parallel claims never hand the same message to two workers
for i in 1 2 3 4 5 6; do ( $P -c "select (select string_agg(e->>'id', ',') from jsonb_array_elements(public.admission_comms_claim(3,120)) e)" > $OUT/c$i 2>/dev/null ) & done; wait
ALL=$(cat $OUT/c* | tr ',' '\n' | grep -v '^$' | sort | wc -l); UNI=$(cat $OUT/c* | tr ',' '\n' | grep -v '^$' | sort -u | wc -l)
echo "messages claimed twice (expect 0): $(( ALL - UNI ))"
$P -c "drop function public.zz_m2_mkapp(text, uuid)" >/dev/null
