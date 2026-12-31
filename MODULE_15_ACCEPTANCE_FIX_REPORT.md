# Module 15 (Transport & Fleet): acceptance fix report

Branch `fix/m15-acceptance-conditions-gemini`, based on `e70021c5cfd6f9f1539ac5a5b38c767225ef18df` (the remediation commit).
Scope: only the four findings from the final acceptance audit (F1 to F4). No M15 feature was rebuilt. Synthetic data and a disposable PostgreSQL 16 only. No production access, no PR, no merge, no deploy.

Labels: PASS = run and passed here. FAIL = run and failed. NOT RUN = not run here. EXTERNALLY UNVERIFIED = cannot be proven from this sandbox.

## Self-review disclosure

The final acceptance audit and these fixes were both done by Claude, so this is not an independent review. A different agent must do the final acceptance.

The final audit missed one thing that this work found: `public.transport_parent_summary` (the application path behind `GET /api/v1/transport/parent/summary`) had no verification, suspension, dispute or custody check at all. The audit only measured direct table reads. Fixed here as part of F1.

## Summary

| Finding | Result | Evidence |
|---|---|---|
| F1 guardian RLS, all five legacy tables, plus the parent summary | FIXED | red on base, green after (below) |
| F2 harness false green | FIXED | `runSuite`, plus a mutation test that catches 6 of 6 injected faults |
| F3 UTC vs database session date | FIXED | 5 of 26 midnight cases red on base, 26 of 26 green after |
| F4 ESLint warning | FIXED | `eslint --max-warnings 0 lib tests app` exits 0 |

## F1. Guardian access on legacy transport tables

Root cause (OBSERVED): Module 4 redefines `private.is_guardian_of` as category `basic`. The five legacy policies from migration 042 used it, so a `category_block[transport]` custody restriction did not block direct reads. The parent summary function never consulted Module 4 at all.

Fix: new migration `supabase/migrations/20261219015003_m15_acceptance_guardian_rls.sql` (239 lines, re-runnable; sorts after `…015002` and before the Module 4 migrations).

- `private.transport_guardian_allowed(tenant, student, guardian_id)` (line 12). Calls `private.fam_access_reason(..., 'transport', 'access')` and allows only the result `allowed`. Fails closed (returns false) if any argument is null or if `fam_access_reason` does not exist (Module 4 not installed). Executable by `service_role` only.
- `private.transport_guardian_can_read(tenant, student)` (line 26). The RLS helper: a parent member whose guardian row passes the check above.
- Policies recreated on all five tables, with the admin branch and the assignment clauses unchanged: `transport_routes_select` (43), `transport_stops_select` (59), `student_transport_assignments_select` (75), `transport_trips_select` (85), `transport_boarding_events_select` (101).
- `public.transport_parent_summary` (123) recreated with four added `transport_guardian_allowed` conditions: children (192), boarding events (204) and both notice blocks (218, 229). Still `service_role` only (238 to 239).

Authorised application paths are preserved: the device/tracking path uses `authorize_guardian_access` (unchanged), and the summary RPC keeps working for a verified guardian.

Evidence, real PostgreSQL with the Module 4 migrations (`M4_MIGRATIONS_DIR=/tmp/m4only`), `tests/db/module15-guardian-rls.pg.mjs`:

| State | Base `e70021c5` direct rows | Base summary | Fixed (direct and summary) |
|---|---|---|---|
| verified | 7 | open | open (children 1, events 1, notices 1) |
| disputed | 0 | open (leak) | closed |
| revoked | 0 | open (leak) | closed |
| suspended | 0 | open (leak) | closed |
| custody `no_info_access` | 0 | open (leak) | closed |
| custody `category_block[transport]` | 7 (leak) | open (leak) | closed |
| custody `category_block[fees]` | open | open | open (correct, not a transport block) |
| custody `no_pickup` | open | open | open (see residual risks) |
| transport grant withdrawn | n/a | open (leak) | closed (`category_not_granted`) |
| inactive guardian | n/a | open (leak) | closed |

Result on the base: 6 passed, 8 failed. Fixed: 14 of 14 pass. A parity check confirms direct reads and the summary agree with `authorize_guardian_access` in every state. Staff, another child's parent and a bare parent are covered.

Fail-closed when Module 4 is absent: `tests/db/module15-guardian-rls-nom4.pg.mjs`, 7 of 7 PASS (linked parent reads 0 rows on the five legacy tables and the five M15 tables, summary is empty, staff unaffected, helper privileges). The legacy PGlite test `tests/db/transport-operations.test.ts` gained the same fail-closed case, and its main test now installs a documented stand-in for the Module 4 decision (the real one is covered in real PostgreSQL).

Operational consequence: until Module 4 is deployed, the parent portal transport view is empty. This is deliberate (fail closed).

## F2. Harness integrity

`tests/db/module15-pg-harness.mjs` now exports `runSuite({ name, expectedTests, body })` (line 134). It exits 0 only when all of these hold: the database was created, the body threw nothing, zero assertions failed, exactly `expectedTests` assertions ran, and the database was dropped and verified gone. `unhandledRejection` and `uncaughtException` exit 1. A failed setup no longer leaks a database.

Suites moved to it: remediation (38), concurrency (5), guardian-m4 (8), plus the two new guardian suites (7, 14).

Mutation test `tests/db/module15-harness-mutation.mjs` copies the concurrency suite and harness into a scratch folder, injects one fault per run and requires a nonzero exit, no `PASS` line, and the right failure message. A control run must still pass. Result: PASS, 6 of 6 mutants caught (exception after the last assertion, which was the original false green; exception before any assertion; count too high; count too low; unhandled rejection; cleanup failure). Two databases leaked on purpose by the fault runs (the unhandled-rejection exit and the cleanup mutant) were dropped by the script; 0 `m15_h_*` databases remain.

## F3. Timezone mismatch in child tracking

Root cause (OBSERVED): `getParentChildTracking` compared `transport_trips.trip_date` (written by the database as `current_date` in the DB session timezone) with a UTC date from the application clock. Around midnight the dates differ, and a trip running across midnight stays on the earlier date.

Fix: `lib/modules/transport-fleet/service.ts` selects the in-progress trip by `started_at >= now - ACTIVE_TRIP_MAX_AGE_HOURS` (constant, 16 hours, line 34; query at line 214). Timezone independent. A never-closed trip older than the window is not shown. Alight/absent handling and ping expiry are unchanged.

Test: `tests/db/module15-tracking-timezone.pg.test.ts` (real PostgreSQL, skipped without `DATABASE_URL`). Faked clock at 18:29:59Z, 18:30:01Z, 23:59:59Z, 00:00:01Z, 05:29:59Z, 05:30:01Z and 09:00:00Z, run under both a UTC and an Asia/Kolkata database session, plus: a trip started before midnight and still running, a stale trip is hidden, a completed trip is hidden, alighted stops sharing across midnight, and a real `transport_trip_start` call. Base service: 5 failed, 21 passed. Fixed: 26 of 26 pass.

Open design point (INFERRED): the 16-hour window is a judgement call. A trip genuinely longer than 16 hours would stop showing. It is one named constant.

## F4. ESLint

The unused `e` in `module15-remediation.pg.mjs` is removed. The refactor also left `ok` unused in `module15-guardian-m4.pg.mjs`; removed. `npx eslint --max-warnings 0 lib tests app`: exit 0.

## Verification matrix (final run, this branch)

| Check | Result |
|---|---|
| `module15-remediation.pg.mjs` | PASS 38/38, cleanup verified |
| `module15-concurrency.pg.mjs` | PASS 5/5, cleanup verified |
| `module15-guardian-rls-nom4.pg.mjs` | PASS 7/7 |
| `module15-guardian-rls.pg.mjs` (with M4) | PASS 14/14 |
| `module15-guardian-m4.pg.mjs` (with M4) | PASS 8/8; without `M4_MIGRATIONS_DIR` it reports NOT RUN and exits 2 |
| `module15-harness-mutation.mjs` | PASS 6/6 mutants caught, control passes |
| `module15-tracking-timezone.pg.test.ts` | PASS 26/26 |
| `tests/db/transport-operations.test.ts`, `module15-transport-fleet.test.ts`, `module15-transport-guardian.test.ts` | PASS 38/38 |
| `npx tsc --noEmit` | PASS (exit 0) |
| `npx eslint --max-warnings 0 lib tests app` | PASS (exit 0) |
| Full `npx vitest run` | 1570 passed, 2 failed, both pre-existing and unrelated to M15 (`tests/db/financial-intelligence-3b.test.ts` large refund; `tests/desk-modules-services.test.ts` complaints overdue). They fail the same way on the base. |
| `npm run build` | NOT RUN |
| Live Module 4 branch | EXTERNALLY UNVERIFIED (see below) |

## Residual risks and limits

1. **`transport_notices` RLS still uses `is_guardian_of`** (migration 042). It is not one of the five tables in this brief, so it is unchanged. A guardian with a `category_block[transport]` restriction can still read notices by direct database access. The summary RPC branch for notices IS fixed. Recommend the same helper in a follow-up.
2. **`no_pickup` custody restriction does not hide tracking.** That is Module 4's design (it restricts pickup, not information); the tests assert it.
3. **Module 4 files tested are copies** at `/tmp/m4only/70 to 73.sql`, not diffed against the live Module 4 branch. The contract used is `fam_access_reason(tenant, student, guardian, category, mode)` and `fam_categories()` containing `transport`. Re-run the two M4 suites against the real branch before relying on this. EXTERNALLY UNVERIFIED.
4. **No HTTP-level test** of the device and parent routes; the service and database layers are tested.
5. **Migration must be applied** before deploy; nothing was applied to any real database. The 015003 file is plain SQL and re-runnable.
6. The unhandled-rejection handler exits immediately and can leave its disposable database behind (the exit code is still 1). Only affects disposable test databases.

## Files

New: `supabase/migrations/20261219015003_m15_acceptance_guardian_rls.sql`, `tests/db/module15-guardian-fixture.mjs`, `module15-guardian-rls.pg.mjs`, `module15-guardian-rls-nom4.pg.mjs`, `module15-harness-mutation.mjs`, `module15-pg-harness.d.mts`, `module15-tracking-timezone.pg.test.ts`.
Changed: `lib/modules/transport-fleet/service.ts`, `tests/db/module15-pg-harness.mjs`, `module15-remediation.pg.mjs`, `module15-concurrency.pg.mjs`, `module15-guardian-m4.pg.mjs`, `tests/db/transport-operations.test.ts`.

## How to re-run

```
export DATABASE_URL=postgres://postgres@localhost/postgres?host=/tmp/pg&port=54329
node tests/db/module15-remediation.pg.mjs
node tests/db/module15-concurrency.pg.mjs
node tests/db/module15-guardian-rls-nom4.pg.mjs
M4_MIGRATIONS_DIR=<folder with the Module 4 migrations> node tests/db/module15-guardian-rls.pg.mjs
M4_MIGRATIONS_DIR=<same> node tests/db/module15-guardian-m4.pg.mjs
node tests/db/module15-harness-mutation.mjs
npx vitest run tests/db/module15-tracking-timezone.pg.test.ts
```
