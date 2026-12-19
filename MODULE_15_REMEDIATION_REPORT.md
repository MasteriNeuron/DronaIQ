# Module 15 (Transport & Fleet): Remediation Report

- Branch: `fix/m15-transport-fleet-remediation-gemini` (from the audited commit `24b19385681a7ef201341df7ab88e657ebefa9df`)
- Audit being answered: `MODULE_15_INDEPENDENT_ACCEPTANCE_AUDIT.md` (verdict REJECTED as submitted)
- Implemented by Claude at the owner's instruction. All data in tests is synthetic. No real database, no production system and no other branch was touched.
- Labels: PASS, FAIL, NOT RUN, EXTERNALLY UNVERIFIED, PARTIAL.

## Verdict

All five blocking findings (H1 to H5) are resolved and verified on real PostgreSQL 16, except one named gap inside H1 (custody orders, see below). M1 to M7 are resolved. L1 to L6 are resolved or recorded. This is **not** a claim of BACKEND COMPLETE: Modules 11, 18, 25 and 28 have no consumers in the repository, the GPS provider is a device-side concern, and Module 4 is not merged into this branch (see "Remaining dependencies").

## Design in one paragraph

A new additive, re-runnable migration `20261219015002_m15_transport_remediation.sql` extends the existing sources of truth (016, 018, 042, the audited 015001). It adds no duplicate vehicle, route, trip or assignment system. Evidence and money-adjacent writes now go through `security definer` RPCs that are callable by `service_role` only, take locks in a fixed order, write audit rows and are idempotent per actor. `service_role` keeps SELECT only on the evidence tables. Guardian access is decided in the TypeScript service by Module 4's real contract and fails closed. Guardian branches were removed from Module 15's row-level security, so there is no migration-order dependency on Module 4.

## Blocking findings

### H1: Guardian security (Module 4 contract). RESOLVED (PARTIAL on custody orders)
- `lib/modules/transport-fleet/guardian.ts` calls `public.authorize_guardian_access(tenant, user, student, category, purpose)` and `public.check_fam_consent(...)`. Anything other than an explicit `guardian-access.v1` or `guardian-consent.v1` allow is a generic 403: unknown contract, missing function (Module 4 not applied), RPC error, string-typed flags. The refusal reason is logged as a code and never sent to the client, because it could reveal a custody order.
- Enforced on every guardian-facing operation: apply for a seat (access `transport` plus consent `transport_service`), cancel an application (own application and access), child tracking (access plus consent `transport_tracking`), and the no-dues view (access). The old ownership-only check `assertGuardianOwnsStudent` is gone. Authorization runs before any data is read (unit test uses a database stub that throws on `from()`).
- RLS: parents have no direct read of applications, incidents, clearance or GPS rows.
- Evidence: 28 unit tests (PASS). Real PostgreSQL with the Module 4 migrations applied on top (`module15-guardian-m4.pg.mjs`, 8/8 PASS): contract shape, unlinked parent denied, disputed, suspended and revoked links denied, unknown category and empty purpose raise, no consent record means consent not granted, and Module 15 tables still hide evidence from parents.
- **Gap (PARTIAL):** a custody restriction order (`restricted_by_order`) is not seeded in the real-PostgreSQL test. It is covered only at adapter level (any non-allow, including that reason, becomes 403 and is not leaked) and by Module 4's own function, which I did not re-test.

### H2: GPS authenticity. RESOLVED
- Staff `POST /api/v1/transport/fleet/gps` is removed (GET status remains). Pings arrive only at `POST /api/device/transport-gps` (outside `/api/v1`, no cookies, no ambient authority).
- Signed requests only: `x-dronaiq-device` (vehicle id), `x-dronaiq-timestamp`, `x-dronaiq-signature` (body HMAC, plus or minus 5 minutes), credential derived from `INTEGRATION_KEY_SECRET`, tenant and key version. A bare bearer token is refused so a leaked log line cannot be replayed. One uniform 401 for every failure. 503 if the master secret is missing or short (never open).
- The body cannot carry vehicle, trip or tenant (strict schema). The database derives the vehicle's single in-progress trip and locks it. It enforces the enabled flag, a plus or minus 2 min / 30 s timestamp window, duplicate suppression (unique tenant, trip, time), out-of-order rejection, and a server-side rate limit counted on arrival time. A 2 KB body limit and per-IP and per-vehicle in-process limiters sit in front.
- Staff issue, rotate and disable per-vehicle credentials (`vehicles/[id]/gps-credential`, shown once, never stored; rotation or disable invalidates old tokens at once). All audited.
- Evidence: 4 device-auth unit tests, 8 database checks in the 38-check suite (disabled, no active trip, trip derived, stale, future, duplicate, out-of-order, rate limit, service role cannot insert directly), and the concurrency scenario (4 connections, same timestamp, one row). PASS.

### H3: GPS retention. RESOLVED
- `transport_prune_gps_events(batch, max_batches)` physically deletes expired rows in bounded batches. A TTL ceiling (at most 7 days) is a database constraint.
- Authenticated schedule: `GET /api/cron/transport-gps-prune` (Bearer `CRON_SECRET`), documented as an hourly cron in `docs/DEPLOY_MILESWEB.md`. The daily cron also calls the prune as a backstop.
- Staff RLS hides expired rows (`expires_at > now()`). The function is not executable by `anon` or `authenticated`.
- Evidence: expired rows deleted (and counted), hidden before deletion, cross-tenant untouched, in both the PGlite and the real-PostgreSQL suites. PASS.
- **Operational dependency:** the hourly job must actually be scheduled on the server (EXTERNALLY UNVERIFIED).

### H4: Idempotency. RESOLVED
- Unique keys are now per actor (`tenant, actor, key`). Replay returns the original only for the same actor and an identical request hash. The same key with different content returns 409 `idempotency_key_reused` with no ids in the message. A different actor re-using a key simply gets its own row. Keys must match `^[A-Za-z0-9._:-]{16,160}$`. An advisory transaction lock makes concurrent identical requests safe.
- Applies to applications, incidents, fuel logs and maintenance.
- Evidence: replay, reused-key rejection, cross-actor isolation, weak keys, a 4-connection race (exactly one row) and a duplicate live application check. PASS.

### H5: Odometer. RESOLVED
- A trigger accepts odometer changes only inside the fuel-log RPC (a writer setting) and rejects regression. The vehicle spec upsert no longer accepts or touches the odometer (the strict schema rejects `current_odometer_km`).
- Evidence: spec upsert keeps the reading, direct SQL write refused (55000), regression refused (P0422), 6-connection fuel logging ends at the highest accepted reading and never decreases. PASS.

## Additional findings

| Id | Resolution | Evidence |
|---|---|---|
| M1 waitlist | Positions are FIFO and no longer count the applicant itself. Releasing a seat (assignment ended or deleted) promotes the earliest waiter by trigger. Locks are always route, then vehicle, then application (a deadlock found by the new concurrency harness was fixed this way). | PASS (suite plus concurrency) |
| M2 capacity and compliance | Capacity is per vehicle across routes. No vehicle, inactive vehicle or null seats fails closed. Expired vehicle or crew documents block allocation. A wheelchair-needing application requires an accessible vehicle. | PASS |
| M3 no-dues | Per session, `pending_verification` or `not_applicable` unless a decided, evidence-backed clearance exists. Only active assignments count. Maker-checker (propose, then a different person decides), evidence required, append-only history table, audit rows. | PASS |
| M4 tenant delete | The append-only trigger allows deletion only inside a tenant cascade. | PASS |
| M5 error leakage | `mapErr` never forwards database text. It maps known codes to fixed messages and returns 500 otherwise. | 14 unit cases PASS |
| M6 roles | The service derives allowance from `can(role, permission)`, the same table the routes use (accountant has none). | PASS |
| M7 audit and idempotency | Zones, specs, maintenance, charge schedules, credentials and clearance write audit rows. Maintenance is idempotent. | PASS |

## Low findings
- **L1** tracking: guardian checks first, the child's own active assignment, the route's in-progress trip today, nothing once the child is alighted or absent, latest unexpired ping only, explicit errors (no silent `maybeSingle`). PASS by code review and unit tests (authorization order); the child-state branches are NOT covered by a real-PostgreSQL test (PARTIAL).
- **L2** incidents: trip derives route and vehicle, mismatches and unassigned students are rejected, and an acknowledge step exists. PASS.
- **L3** charge schedules: `published_at` is set by an explicit publish step, overlaps are rejected, date validation added. PASS.
- **L4** migration ordering: the migration is additive and re-runnable, and no longer depends on Module 4. Its version (`20261219015002`) is unchanged from the 015001 convention. Whether to renumber at program integration is the owner's call (PARTIAL, documented).
- **L5** env vars: documented in `docs/DEPLOY_MILESWEB.md`.
- **L6** harness: rewritten. It builds a disposable database, replays all migrations, runs five multi-connection scenarios and drops the database. Exit 0 only when all pass and cleanup is verified. Exit 2 "NOT RUN" without `DATABASE_URL`. PASS (verified exit codes 0, 0 and 2).

## Verification results (observed on this branch)

| Check | Result |
|---|---|
| All 46 migrations replay on PostgreSQL 16, remediation re-applied twice | PASS |
| Forced RLS on all transport tables | PASS |
| `tests/db/module15-remediation.pg.mjs` (38 checks) | PASS, exit 0, cleanup verified |
| `tests/db/module15-concurrency.pg.mjs` (5 scenarios, 3 consecutive runs earlier) | PASS, exit 0 |
| `tests/db/module15-guardian-m4.pg.mjs` (Module 4 on top, 8 checks) | PASS, exit 0 |
| PGlite `tests/db/module15-transport-fleet.test.ts` (rewritten to the new contract) | 5/5 PASS |
| New unit tests: guardian and error mapping (28), device auth (4), schemas | PASS |
| `npx tsc --noEmit` | PASS (exit 0) |
| ESLint on every changed file | PASS (0 errors, 0 warnings) |
| API guard test (`tests/security/api-v1-guard.test.ts`) | PASS |
| Full Vitest: 85 files, 1545 tests | 1543 pass, 2 fail. Both failures pre-exist on the audited base and on its parent: `desk-modules-services` (complaints overdue) and `financial-intelligence-3b` (large refund). Not caused by this change. |
| Production build (`npm run build`) | NOT RUN |
| Live server, scheduler and real GPS device | EXTERNALLY UNVERIFIED |

## Changed files

- Migration: `supabase/migrations/20261219015002_m15_transport_remediation.sql` (new)
- Service and libs: `lib/modules/transport-fleet/service.ts` (rewritten), `guardian.ts`, `gps-device.ts` (new), `schemas.ts`, `gps-adapter.ts`
- Routes (new): `app/api/device/transport-gps`, `app/api/cron/transport-gps-prune`, `vehicles/[id]/gps-credential`, `applications/[id]/cancel`, `incidents/[id]/acknowledge`, `charge-schedules/[id]/publish`, `no-dues/proposals/[id]/decide`
- Routes (changed): `gps` (staff POST removed), `no-dues` (POST now proposes), `app/api/cron/daily` (prune backstop)
- Tests: `tests/db/module15-pg-harness.mjs`, `pg-bootstrap.sql`, `module15-remediation.pg.mjs`, `module15-concurrency.pg.mjs`, `module15-guardian-m4.pg.mjs`, `module15-transport-fleet.test.ts`; `tests/unit/module15-transport-*.test.ts`; `tests/security/migrations-guard.test.ts` (one new table, 200 scoped tables)
- Docs: `docs/DEPLOY_MILESWEB.md`, a superseded note on `docs/MODULE_15_TRANSPORT_FLEET_FINAL_REPORT.md`, this report

## Behaviour changes the owner should know about

1. Staff can no longer post GPS pings through `/api/v1`. Devices post signed pings to `/api/device/transport-gps`.
2. `POST .../no-dues` now creates a proposal. A different authorized person must approve it at `.../no-dues/proposals/<id>/decide` before it counts.
3. Idempotency keys must be 16 to 160 safe characters. Existing clients that send short keys will get 422.
4. A missing document does not block a seat; only an expired one does (design decision: schools often have no document rows yet).
5. The in-process rate limiters on the device endpoint are per server process. The database-side rate limit is the real control.
6. `HANDOFF.md` does not exist on this branch's base, so it was not updated. Please carry this report's contents into it at merge.

## Remaining dependencies (not done, by design)

- Module 4 must be merged. Its migrations (`20261221000070` to `73`) sort after this one; they were shown to apply cleanly on top and to leave this migration re-runnable. Until Module 4 is applied, every guardian operation refuses (fail closed).
- Modules 11, 18 and 25 have no consumers of the charge schedules or the `transport.*` events, and Module 28 campus ownership is still a free-text column. I did not claim any of these integrations.
- The GPS provider or tracker hardware, the hourly prune schedule and `INTEGRATION_KEY_SECRET` and `CRON_SECRET` on the server are operational prerequisites.
- Not run: a production build, a browser or phone check, and any load test beyond the 4 to 6 connection concurrency scenarios.
