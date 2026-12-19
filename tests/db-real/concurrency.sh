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
