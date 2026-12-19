#!/bin/bash
# Replays every migration on a real PostgreSQL server (PGHOST/PGPORT/PGUSER from env) with Supabase-like roles, then runs the SQL tests.
set -e
DB=${1:-m1_test}; P="psql -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
$P -d $DB -f "$(dirname "$0")/bootstrap.sql" >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null 2>/tmp/mig.err || { echo "MIGRATION FAILED: $f"; cat /tmp/mig.err; exit 1; }; done
echo "migrations replayed: $(ls supabase/migrations/*.sql | wc -l)"
for t in "$(dirname "$0")"/*.sql; do [ "$(basename $t)" = bootstrap.sql ] || { echo "== $(basename $t)"; $P -d $DB -f "$t" 2>&1 | grep -E "PASS|FAIL|ERROR|PASSED" ; }; done
