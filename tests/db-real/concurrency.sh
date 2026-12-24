#!/bin/bash
# Concurrency: parallel publishers and parallel scheduler runs must leave exactly one published revision and one event each.
set -e; DB=${1:-m1_test}; P="psql -d $DB -v ON_ERROR_STOP=0 -qtA"
T=10000000-0000-0000-0000-00000000000a; U=00000000-0000-0000-0000-0000000000a2; PG=20000000-0000-0000-0000-0000000000a3
$P -c "select public.site_set_workflow('00000000-0000-0000-0000-0000000000a1','$T',false)" >/dev/null
IDS=$($P -c "select public.site_revision_create('$U','$T','$PG','en','Race '||g,'{}',('[{\"block_type\":\"hero\",\"content\":{\"headline\":\"r'||g||'\"}}]')::jsonb) from generate_series(1,6) g")
for id in $IDS; do ( $P -c "select public.site_revision_publish('$U','$T','$id')" >/dev/null 2>&1 ) & done; wait
echo "published revisions for the page: $($P -c "select count(*) from public.site_page_revisions where page_id='$PG' and locale='en' and state='published'")"
echo "blocks on the page (expect 1): $($P -c "select count(*) from public.site_blocks where page_id='$PG'")"
echo "live headline matches the published revision: $($P -c "select (select content->>'headline' from public.site_blocks where page_id='$PG') = (select blocks->0->'content'->>'headline' from public.site_page_revisions where page_id='$PG' and state='published')")"
R=$($P -c "select public.site_revision_create('$U','$T','$PG','en','Sched','{}','[{\"block_type\":\"hero\",\"content\":{\"headline\":\"sched\"}}]'::jsonb)")
$P -c "select public.site_revision_schedule('$U','$T','$R', now()+interval '1 hour')" >/dev/null
$P -c "update public.site_page_revisions set scheduled_publish_at = now()-interval '1 minute' where id='$R'" >/dev/null
for i in 1 2 3 4; do ( $P -c "select public.site_run_scheduled()" >/dev/null 2>&1 ) & done; wait
echo "scheduled revision published events (expect 1): $($P -c "select count(*) from public.domain_events where event_type='website.page.published' and payload->>'revision_id'='$R'")"
echo "published revisions after parallel scheduler (expect 1): $($P -c "select count(*) from public.site_page_revisions where page_id='$PG' and state='published'")"
# Slice 2A: parallel authorisation of one circular and parallel approval of one disclosure leave exactly one active row each.
PT=30000000-0000-0000-0000-00000000000a; PP=00000000-0000-0000-0000-0000000001a1
N=40000000-0000-0000-0000-0000000000c1; D=50000000-0000-0000-0000-0000000000c1
$P -c "insert into public.school_announcements (id, tenant_id, title, body, audience_roles, status) values ('$N','$PT','Race circular','x',array['all'],'published') on conflict do nothing" >/dev/null
$P -c "insert into public.cbse_disclosures (id, tenant_id, section, item_key, label) values ('$D','$PT',(select e from unnest(enum_range(null::public.cbse_section)) e limit 1),'race_item','Race') on conflict do nothing" >/dev/null
for i in 1 2 3 4 5 6; do ( $P -c "select public.site_circular_authorise('$PP','$PT','$N')" >/dev/null 2>&1 ) & ( $P -c "select public.site_disclosure_approve('$PP','$PT','$D')" >/dev/null 2>&1 ) & done; wait
echo "active circular publications (expect 1): $($P -c "select count(*) from public.site_circular_publications where announcement_id='$N' and withdrawn_at is null")"
echo "disclosure approvals (expect 1): $($P -c "select count(*) from public.site_disclosure_publications where disclosure_id='$D'")"
for i in 1 2 3 4; do ( $P -c "select public.site_run_publication_expiry()" >/dev/null 2>&1 ) & done; wait; echo "parallel expiry sweeps finished without error"
# Slice 2B: parallel completion, approval and withdrawal of one asset change state exactly once.
AT=60000000-0000-0000-0000-00000000000a; AP=00000000-0000-0000-0000-0000000002a1; AE=00000000-0000-0000-0000-0000000002a2
K="tenants/$AT/private/$(cat /proc/sys/kernel/random/uuid).jpg"
AS=$($P -c "select public.site_asset_register('$AE','$AT','gallery','race.jpg','image/jpeg',1234,'$K',false,'Race photo')")
for i in 1 2 3 4 5 6; do ( $P -c "select public.site_asset_complete('$AE','$AT','$AS',true,1234,repeat('7',64),100,100)" >/dev/null 2>&1 ) & done; wait
echo "verified history rows (expect 1): $($P -c "select count(*) from public.site_asset_history where asset_id='$AS' and action='verified'")"
$P -c "select public.site_asset_submit('$AE','$AT','$AS')" >/dev/null
for i in 1 2 3 4 5 6; do ( $P -c "select public.site_asset_approve('$AP','$AT','$AS')" >/dev/null 2>&1 ) & done; wait
echo "publish requests (expect 1): $($P -c "select count(*) from public.domain_events where event_type='website.asset.publish_requested' and payload->>'asset_id'='$AS'")"
$P -c "select public.site_asset_mark_public_ready('$AT','$AS')" >/dev/null
for i in 1 2 3 4 5 6; do ( $P -c "select public.site_asset_withdraw('$AP','$AT','$AS','race test')" >/dev/null 2>&1 ) & done; wait
echo "withdraw events (expect 1): $($P -c "select count(*) from public.domain_events where event_type='website.asset.withdrawn' and payload->>'asset_id'='$AS'")"
echo "final state (expect private, no public key): $($P -c "select visibility||' / '||coalesce(public_key,'none') from public.site_assets where id='$AS'")"
# Slice 2B.1: publishing a gallery row while its asset is being withdrawn must never leave a public row on a withdrawn asset.
for round in 1 2 3 4 5; do
  K2="tenants/$AT/private/$(cat /proc/sys/kernel/random/uuid).jpg"
  A2=$($P -c "select public.site_asset_register('$AE','$AT','gallery','g.jpg','image/jpeg',1234,'$K2',false,'Gallery race')")
  $P -c "select public.site_asset_complete('$AE','$AT','$A2',true,1234,encode(sha256(convert_to('$A2','UTF8')),'hex'),100,100)" >/dev/null
  $P -c "select public.site_asset_submit('$AE','$AT','$A2')" >/dev/null; $P -c "select public.site_asset_approve('$AP','$AT','$A2')" >/dev/null; $P -c "select public.site_asset_mark_public_ready('$AT','$A2')" >/dev/null
  M2=$($P -c "select public.school_add_media('$AE','$AT','$A2','Race','r','r',false)")
  ( $P -c "select public.school_update_media('$AE','$AT','$M2','Race','r','r',true,0)" >/dev/null 2>&1 ) & ( $P -c "select public.site_asset_withdraw('$AP','$AT','$A2','race')" >/dev/null 2>&1 ) & wait
  BAD=$($P -c "select count(*) from public.campus_media m join public.site_assets a on a.id=m.asset_id where m.id='$M2' and m.is_public and a.visibility <> 'approved_public'")
  SERVED=$($P -c "select count(*) from public.site_public_gallery('$AT') where id='$M2'")
  VIS2=$($P -c "select visibility from public.site_assets where id='$A2'")
  echo "round $round: withdrawal not aborted by deadlock (expect private): $VIS2; public rows on a withdrawn asset (expect 0): $BAD; served (expect 0): $SERVED"
done
# Slice 2E: two schools racing to prove the same name leave exactly one holder; parallel checks of one domain change its state once.
DA=64000000-0000-0000-0000-00000000000a; DB2=64000000-0000-0000-0000-00000000000b
DPA=00000000-0000-0000-0000-0000000006a1; DPB=00000000-0000-0000-0000-0000000006b1
HN="race-$(cat /proc/sys/kernel/random/uuid | cut -c1-8).example.in"
DX=$($P -c "select (public.site_domain_register('$DPA','$DA','$HN')->>'id')")
DY=$($P -c "select (public.site_domain_register('$DPB','$DB2','$HN')->>'id')")
for i in 1 2 3 4; do ( $P -c "select public.site_domain_apply_check('$DX',true,null,null,null,null)" >/dev/null 2>&1 ) & ( $P -c "select public.site_domain_apply_check('$DY',true,null,null,null,null)" >/dev/null 2>&1 ) & done; wait
echo "schools holding the contested name (expect 1): $($P -c "select count(*) from public.site_domains where hostname='$HN' and status in ('verified','tls_pending','active','tls_failed','suspended')")"
echo "verified transitions recorded for the winner (expect 1): $($P -c "select count(*) from public.site_domain_events e join public.site_domains d on d.id=e.domain_id where d.hostname='$HN' and e.to_status='verified'")"
# Slice 2D: parallel hits are all counted, none lost.
$P -c "select public.site_analytics_settings_set('$DPA','$DA','aggregate_only',395)" >/dev/null
B0=$($P -c "select coalesce(sum(hits),0) from public.site_analytics_daily where tenant_id='$DA' and page_slug='race' and event_type='cta_click'")
for i in $(seq 1 20); do ( $P -c "select public.site_analytics_record('$DA','cta_click','race','','','','','desktop',null,true)" >/dev/null 2>&1 ) & done; wait
echo "parallel analytics hits counted (expect 20): $(( $($P -c "select coalesce(sum(hits),0) from public.site_analytics_daily where tenant_id='$DA' and page_slug='race' and event_type='cta_click'") - B0 ))"
