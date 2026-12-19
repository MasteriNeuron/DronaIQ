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
