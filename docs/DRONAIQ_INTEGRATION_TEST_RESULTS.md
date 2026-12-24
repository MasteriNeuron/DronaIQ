# DronaIQ — Integration Test Results

## Candidate 1.2 (`integration/dronaiq-backend-trial-candidate-1-2`, 2026-12-24)

Local machine, 2 cores, disposable PostgreSQL 16 on port 55432, synthetic data. No hosted service or provider call.

| Check | Command | Result |
|---|---|---|
| Full suite, serial | `COMMS_PG_URL=… MC_PG_URL=… DATABASE_URL=… npx vitest run --no-file-parallelism` at `d8c1c9a2` | 298 files: 293 passed, 1 failed, 4 skipped. **5,493 passed, 1 failed, 22 skipped.** No unhandled errors |
| The one failure | `phase7-launch` (new env var missing from the deploy guide) | Fixed in `06914c03`; that file 19/19. The full suite was **not** repeated after this documentation change |
| Guardian-contract tests gated on `M04_MIGRATIONS_DIR` | module 16, 19, 22 | **Not applicable** here (they need a tree without Module 4); they skip |
| Standalone scripts, fresh seeded database each | `node tests/db/<name>.pg.mjs` | module10, 11, 12, 15 (5/5), 25 pass |
| Standalone, still failing (same as 1.1) | same | module13: cleanup blocked by `hr_loan_repayments` append-only. module15-remediation: 37/38 (tenant delete blocked). module15-guardian-rls-nom4: needs Module 4 absent |
| Standalone, not run | module15-guardian-rls, -guardian-m4 | Not runnable on the combined tree |
| Migrations | fresh; 1.1 (157) then 1.2 (6); same with synthetic legacy rows loaded in between; rerun | 163 applied; catalogs identical (functions, columns, relations, constraints, indexes, policies, triggers); rerun applies 0; 9 constraints unvalidated, as before |
| TypeScript | `npx tsc --noEmit` | pass |
| ESLint | `npx eslint .` | **1 error**, 29 warnings; the error is the old one in `teacher/student-details/page.tsx` |
| ESLint with Neon's `b53e92d2` page overlaid | throwaway worktree | 0 errors, 29 warnings |
| Production build, unmodified | `npm run build` | **Blocked**: Google Fonts returns 403 from this environment |
| Build with `f2d30f79` fonts and `b53e92d2` page overlaid | `env -u NODE_OPTIONS npm run build`, synthetic public variables | exit 0. This is **not** the unmodified build |
| GitHub CI | | not run (billing limit, per 1.1) |

**For the frontend owner about `f2d30f79` (not merged here):** its two Baloo 2 files contain **no Devanagari glyphs**, so Hindi
text on school sites using that layout would fall back to another font; the replaced families also ship only weights
400 and 700. No visual check was done.

Branch `integration/dronaiq-platform-hardening-claude`. All results are from this machine on PGlite unless stated. Nothing was run against a hosted database or a real provider.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | **PASS** (exit 0) |
| `next build` (temporary turbopack root, config restored) | **PASS** (exit 0) |
| Migration versions (`scripts/check-migration-versions.mjs`) | **PASS**: 110 distinct, 0 problems |
| Migration guard (`tests/security/migrations-guard.test.ts`) | **PASS**: 588 tests; 560 tenant-scoped tables (534 + 26 from M4), forced RLS, tenant keys |
| ESLint, files written in this pass | **PASS**, zero warnings |
| ESLint, whole repository | **FAIL** (1 error, 17 warnings), **all in files not written in this pass**: `app/portal/teacher/student-details/page.tsx` (error), Aira components and routes, `SitePreview.tsx`, two older test files. Present on `main` (`ba136a8e` etc.). Two unused imports in M4's contact-change routes (arrived with the M4 merge) were removed. "Zero warnings repository-wide" is **not achieved** and not caused here. |
| Full suite (`vitest run`) | 187 files passed, 6 failed, 25 skipped; **3957 tests passed, 7 failed, 198 skipped** |
| Real PostgreSQL concurrency suites (`*.pg.test.ts`) | **NOT RUN** in this pass (skipped by design without `LIB_PG_URL`/`FAM_PG_URL`); they are reported as skipped, not passed |
| Browser / frontend QA | **NOT RUN** (no frontend was changed) |

## The 7 failures

Five are the baseline carried from M38 (unchanged): `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, `site-phone-header` ×2. The sixth baseline item, `financial-intelligence-3b`, is date dependent and passed today.
Two are **inherited from M35's frontend**, merged in unchanged and not editable here: `tests/unit/admin-core.test.ts` (25 console pages, 13 expected, the new ones do not call `requireAdmin("<path>")`) and `tests/unit/site.test.ts`
(14 M35 files use inline `style=`). They are real defects of the M35 frontend, not of the tests. Not re-run on the M35 branch itself.

## New tests (all PASS)

| File | Tests | Covers |
| --- | --- | --- |
| `platform-document-gate.test.ts` | 11 | M25 honours M34 case and support documents, M38 restricted, M37 confidential; grant/revoke immediacy; shares cannot widen; refusal logged |
| `platform-facilities-helpdesk.test.ts` | 6 | M23 link/create, idempotency, statuses independent, cross-campus, duplicate, made-up id, no service configured |
| `platform-it-assets-helpdesk.test.ts` | 5 | M36 link/create, no device data in the ticket, authorisation, duplicate, DB guard |
| `platform-m35-m4-pickup.test.ts` | 5 | custody no-pickup (direct and via authorisation, audited), lifted restriction, disputed/suspended link, protective hold |
| `platform-sensitive-events.test.ts` | 4 | sensitive event families cannot feed M30 or M29 |
| `platform-document-link-guard.test.ts` | 3 | M33, M36, M37 document links |
| `platform-safeguarding-references.test.ts` | 2 | no function outside M34 reads `sg_*`/`sup_*` except reviewed contracts; M34 notices carry no narrative |
| `platform-permission-sweep.test.ts` | 7 | every read function of 16 module prefixes as 6 roles without a duty (see limits in the security review) |

## Existing tests changed (why)

Each changed because the behaviour it described is now stricter or because M4 is now installed; none was loosened.
`medical-m22` (escalation into safeguarding now refused 22023; principal gets P0404), `reception-m21` (`guardian_verified`), `hostel-m31` (a made-up desk ticket is now refused; a real one is linked), `library-m16-remediation` and `family-m19-portals`
(stand-ins set the real M4 function aside and restore it), `alumni-m33` and `it-assets-m36` (the linking user owns the document, since M25 now decides), `migrations-guard` (counts and the M4 table list), `tests/db/pgReal.ts` and `rpcAdapter.ts` (union of the M4 and later helpers).

## Business journeys

The ten requested journeys were **not all built end to end**. Covered across success, invalid input, unauthorised actor, duplicate and retry by the new tests: facility request to helpdesk ticket; IT fault to helpdesk ticket;
safeguarding document confidentiality; extended-day pickup against custody; sensitive events; document linking. Cross-campus is covered for facilities, IT, documents and pickup. Partial failure (for example the helpdesk having no service) is covered for M23 and M36.
Not driven as joint journeys: hostel to mess, student support to compliance evidence, alumni giving to finance, admissions to fees, report card to documents.

## Update after the P0 follow-up

Re-run after adding migration `20261231000320`: `tsc` PASS; version check PASS (111 distinct); documents, unit, security, M34 and M17-M28 suites 1430 passed, 2 failed (the two inherited M35 frontend guards). The 7-failure full-suite figure above was taken before this follow-up; the full suite was not re-run end to end afterwards.

## Second remediation pass (from `ddb80aa8`)

| Check | Result |
| --- | --- |
| `tsc --noEmit` | **PASS** |
| Migration versions | **PASS**: 114 distinct, 0 problems (new: `…000330` document ref guard, `…000340` attachment open, `…000350` M4 contact outbox to M18) |
| Full suite (`vitest run`, no database URL) | 191 files passed, 6 failed, 26 skipped; **4016 tests passed, 7 failed, 200 skipped**. The 7 failures are exactly the same as before this pass: 5 from the baseline (`desk-modules-services` SLA overdue, `hero-studio`, `site-nonce-navigation`, two in `site-phone-header`) and 2 inherited from M35's frontend (`admin-core`, `site`). Nothing new fails. |
| Real PostgreSQL 17 suites | **PASS: all 25 `*.pg.test.ts` files, 194 tests, 0 skipped** (see commands below) |
| Clean build and Module 4 upgrade on real PostgreSQL | **PASS** (`platform-upgrade-path.pg.test.ts`, 2 tests) |
| Cron schedule and secret check | **PASS** (`tests/unit/platform-cron-schedule.test.ts`, 37 tests) |
| Browser / frontend QA | **NOT RUN** |

### Real PostgreSQL 17: exact commands

A disposable cluster inside the session scratch folder, on port 55432 (the user's own PostgreSQL on 5432 was not touched, and no hosted database was contacted):
`initdb -D <scratch>/pgdata17p2 -U postgres -A trust --no-locale -E UTF8`, then `pg_ctl start -D <scratch>/pgdata17p2 -o "-p 55432"`.
Run, with `U=postgres://postgres@127.0.0.1:55432/postgres`:

1. `LIB_PG_URL=$U FAM_PG_URL=$U M9_PG_URL=$U npx vitest run --no-file-parallelism tests/db/*.pg.test.ts`: **20 files passed, 5 skipped; 166 tests passed, 28 skipped.**
2. `LIB_PG_URL=$U FAM_PG_URL=$U M04_MIGRATIONS_DIR=<empty folder> npx vitest run --no-file-parallelism` on `medical-m22-module4`, `library-m16-module4`, `family-m19-module4`: **3 files, 12 tests passed.** These three suites used to layer Module 4's migrations on top of the chain. Module 4 is now part of the chain, so pointing the variable at the real M4 folder fails with "function already exists"; an empty folder makes them run against the chain as it is.
3. `DATABASE_URL=$U npx vitest run --no-file-parallelism tests/db/m17-m28-campus-concurrency.pg.test.ts tests/db/module17-concurrency.pg.test.ts`: **2 files, 16 tests passed.**
4. `LIB_PG_URL=$U npx vitest run tests/db/platform-upgrade-path.pg.test.ts`: **2 tests passed.**

Total: 166 + 12 + 16 = **194 tests passed, 0 skipped** across the 25 real-database files. These include the M4 concurrency suite, M18, M25 and M27 and the M31 to M38 suites.

Two things found on the way: (a) the first attempt ran the files in parallel and 15 tests failed with `duplicate key value violates unique constraint "pg_authid_rolname_index"`: the suites create the cluster-wide roles at the same moment. This is a test-harness race, not a product defect; run these files with `--no-file-parallelism`. (b) The earlier scratch cluster from the previous pass had been damaged by cleanup (`pg_notify` missing); a new one was created.

### New tests in this pass (all PASS)

| File | Tests | What it proves |
| --- | --- | --- |
| `platform-document-link-guard.test.ts` | 4 (+1) | M23 text references and M31 id lists follow the M25 view rule; one unviewable id refuses the whole list |
| `platform-document-gate.test.ts` | 12 (+1) | an attachment link to a restricted document opens with a 60-second URL; ending the person's access stops the next open (`access_withdrawn`) |
| `platform-m4-contact-delivery.test.ts` | 9 | M4 code and notices go through the real M18 outbox and worker; retry; permanent failure; withdrawal on cancel; SMS stop; fail-closed adapter; queueing never activates a change |
| `platform-http-routes.test.ts` | 5 | HTTP boundary: real route handlers, real permission wrapper and service, real SQL on a multi-campus database |
| `platform-upgrade-path.pg.test.ts` | 2 | clean build and M4 out-of-order upgrade on real PostgreSQL 17 |
| `tests/unit/platform-cron-schedule.test.ts` | 37 | every cron route is in the deploy guide, behind the secret, and the outbox job runs every minute |

Existing tests changed (none loosened): `facilities-m23.test.ts` (the compliance record and the linked service sheet are now made by a person who can see the document, which is the new rule).

### What the HTTP-level tests do and do not cover

Covered over HTTP: M25 document list and search, detail and file download for a restricted M34 document: no session (401); a person from the other school (refused, nothing leaked); the person on the case (200, 60-second link); the reporter, an admin (identical answer to a missing id); search and listing do not reveal the title; ending the grant closes the next request; the denial is logged with no file name or case text.
Replaced in these tests: the signed-in user, the membership lookup (read from the same database), the school record and plugin flag, MFA, and private storage (in memory). So the real session, hosted storage and the real MFA check are not exercised here.
**Superseded:** the items listed here as not written were written in the second-pass HTTP verification below (M27, M28, M35, M38, CSV exports, M18 status and contact change). Global search and the cron routes over HTTP are still not covered.


## Second-pass HTTP security verification (from `fd9cca94`)

### How the HTTP harness works (`tests/db/http-harness.ts`)

**Real:** the route handler, `tenantRoute` and its whole gate (same-origin write check, membership lookup, the `x-tenant-id` choice, role and designation check, M27 extra roles and grants through `iam_access_context_v1`, school suspension, plugin entitlement, MFA policy), the services, every SQL function, RLS-bearing tables and triggers, all on a PGlite database built from the real migrations.
**Replaced, and only these:**

| Replaced | By | What that means |
| --- | --- | --- |
| `createAdminClient()` | an adapter over PGlite: `.rpc()` through the same RPC path as the other DB tests, and a small `.from().select().eq()...` builder run as the service role | the hosted Supabase client, PostgREST and the network are not exercised |
| `getAuthenticatedUser`, `getAssuranceLevel` | the test says which synthetic user is signed in and whether they are at aal1 or aal2 | the real session cookie, JWT check and Supabase MFA service are **not** exercised. The test never fakes a *permission*: the rest of the gate is real |
| document storage | in-memory storage | no real Supabase Storage |
| SMS and email providers (M18 tests) | recording test doubles through the real `runOutbox` worker | proves our hand-over, retry, failure and withdrawal; **not** that any provider delivers |

Database: PGlite (PostgreSQL 17 compiled to WebAssembly), single connection. These six files were **not** also run on the PG17 server in this pass; the concurrency cases (M35) therefore prove serialisation inside one engine, and the real-server concurrency suites from the earlier pass still stand on their own.

### New tests (65, all PASS)

| File | Tests | Routes called (all through the real handler) |
| --- | --- | --- |
| `platform-http-m27.test.ts` | 10 | `GET /iam/members`, `GET /iam/me`, `POST /iam/members/[id]/status`, `PUT /iam/members/[id]/role`, `POST` and `GET /iam/grants`, `DELETE /iam/grants/[id]`, `PUT /iam/policy`, `GET /documents`, `GET /documents/report`, `GET /mis/academics-summary` |
| `platform-http-m28.test.ts` | 11 | `GET` and `POST /facilities/locations`, `GET` and `PATCH /facilities/locations/[id]`, `POST .../condition`, `GET /facilities/work-orders`, `GET /work-orders/[id]`, `POST .../transition`, `GET /facilities/assets`, `GET /inventory/items?format=csv` |
| `platform-http-m35.test.ts` | 11 | `POST /extended-day/checkin`, `/checkout`, `/pickups`, `/pickups/[id]/revoke` |
| `platform-http-m38.test.ts` | 14 | `GET` and `POST /helpdesk/tickets`, `GET /tickets/[id]`, `GET` and `POST .../messages`, `.../attachments`, `.../attachments/[aid]/document`, `POST .../assign`, `.../status`, `.../refs`, `GET /helpdesk/reports`, `GET /helpdesk/audit-trail` |
| `platform-http-exports.test.ts` | 10 | `GET /exports/students`, `/exports/staff`, `GET /inventory/items?format=csv`, `GET /extended-day/reports?format=csv`, `GET /payroll/runs/[id]/bank-csv` (no-session and permission only) |
| `platform-http-m18.test.ts` | 9 | `POST /family/guardians/[id]/contact-changes`, `.../contact-changes/[id]/decision`, `/verify`, `/cancel`, `GET /comms/platform/outbox`, `POST /comms/platform/outbox/[id]/ack`, `/requeue` |

### Identity and campus fixtures

* **M27 and exports:** the multi-campus fixture: school A (main and north campuses, 17 students: 12 main, 4 north, 1 unplaced), school B, school C (no plugin entitlements on purpose). Users: school-wide principal, a second principal, a principal limited to the main campus, office staff, teacher, accountant, parent, school B principal, school C principal, and a person with no membership. The exports file adds 420 bulk students (more than two pages of 200), four hostile names (`=HYPERLINK(...)`, `+cmd|...`, `@SUM(...)`, a quoted comma name), hostile staff and inventory names, a school B student and staff member, and two extended-day programmes on different campuses.
* **M28:** two campuses of school A and a campus of school B; a facility manager limited to each A campus; 6 main, 4 north and 1 school B location with marker words searched for in raw response text; work orders, assets and inventory on each.
* **M35:** 10 students with 10 guardians with parent logins, a coordinator and an instructor, a published programme and session with all children checked in, and a school B principal.
* **M38:** the full helpdesk fixture (administrator, service manager, two campus managers, queue manager, three agents, a specialist, an auditor, teacher and a second teacher, three guardians of whom two share a child, a student, a school B administrator, three services, documents of every sensitivity).
* **M18:** the family fixture (principal, a second principal for approval, admin, teacher, four parents, a stranger, school B staff).

### Cases covered

**M27:** no session 401; authorised 200; teacher, accountant and parent 403 with no member data in the body; school B principal sees only school B, cannot choose school A with the header, cannot suspend an A membership (unchanged afterwards); a person with no membership refused; suspend then reactivate takes effect on the very next request; role promotion and demotion apply immediately; a temporary grant opens the gate and revoking it closes it on the next request; `invites:manage` is not grantable (403); a `documents:admin` grant does not override the SQL role check in `docs_report_v1`; MFA policy gives 403 `mfa_required` at aal1 and 200 at aal2, `/iam/me` stays reachable, school B unaffected; a cross-site write is refused and changes nothing.
**M28:** list, filter by another campus, pagination (pages add up exactly to the caller's rows), search; guessed ids from another campus and school B answer exactly as a nonexistent id; cross-school principal refused; update, condition change and work-order transition on another campus refused with data unchanged, same call by the owning manager succeeds; create in another campus or in school B refused; inventory CSV is `text/csv`, attachment, named, free of school B, refused to a parent.
**M35:** no session 401; parent on the staff route and another school's user refused; unauthorised person refused; custody restriction (direct and through an authorisation) refused with no order text, reference or issuer in the body, audited, and the override fields `override`, `skip_custody`, `m4_override`, `verified` ignored; disputed and suspended links refused; protective hold refused for delegate and guardian; revoked and expired authorisation refused; active guardian pickup 201; a custody order made just before checkout takes effect, lifting it restores the right; 6 concurrent checkouts give one check-out time and one pickup event; 6 concurrent attempts under an order all 403.
**M38:** no session 401; requester reads their own; another guardian of the same child, another family, the student, and other staff get exactly the answer a guessed id gets, for the ticket, its messages and its attachments, and cannot post into it (no row written); lists and `q` search never contain another family's ticket, a description or a student name; a north manager cannot see or touch a main-campus ticket and the reverse; school B administrator gets nothing under either school header; internal notes never reach the requester (ticket, message list, refusals); internal and restricted attachments are hidden from the requester, a restricted attachment is refused on open and the refusal does not name the document; a medical document cannot be attached; M22, M34 and M35 references are refused; safeguarding-style text is refused at create and no ticket row exists; a requester cannot set priority or queue (ignored) or an intake channel (refused); replay with the same key returns the same ticket; a requester, an unrelated teacher, a plain agent and another campus manager cannot reassign (ticket unchanged); the right manager can; a requester cannot move a ticket; a stale version conflicts; report export refused to a campus manager and a requester, allowed to the administrator and audited, with counts only; the audit trail is refused to requester and agent and carries no ticket text.
**Exports:** no session 401 on every export route; teacher, accountant and parent 403 with no record; unknown and `safeguarding` entities 404; students file has the exact column list, every one of 441 rows (more than a page), none from schools B or C, formula cells prefixed with `'`, commas and quotes escaped, no medical, allergy, Aadhaar or APAAR number column; content type `text/csv`, attachment filename, `no-store`; staff file has no salary, bank or identity column; an empty dataset is a header-only valid file; school B principal exports only school B; inventory CSV defuses `=1+1`; extended-day CSV is campus-bounded for a main-campus coordinator and refused to a parent.
**M18 and contact change:** the whole flow over routes (request, approve, queue, send, wrong code, right code); a wrong code is answered `200 {verified:false, reason:"mismatch", attempts_left}` and changes nothing; non-digit code 400; another family's account with the right code refused; a used code cannot be reused; an unapproved request, a cancelled request and an expired code cannot complete even with the right code; the requester cannot approve their own request, a parent cannot request or decide, another school cannot decide; queued, sent and failed are visible to staff through `GET /comms/platform/outbox` and none of the responses contains the code, the address, the message text, the guardian name or the e-mail (and the row has no body, payload, variables or address field); parent, teacher, no session and another school's principal learn nothing; acknowledge of a guardian's message is refused to another family, a stranger, no session and another school's principal (row unchanged); transient failure keeps the message queued with one attempt, a later run sends it exactly once; a parent cannot requeue; requeue of a sent message is refused; cancelling withdraws a queued code (status `cancelled`, payload cleared, never sent).

### Results

| Check | Result |
| --- | --- |
| the six new files (65 tests) | PASS |
| `tsc --noEmit` | PASS |
| ESLint on the new files | PASS (0 errors) |
| full suite | 4081 passed, 7 failed, 200 skipped (4288). The 7 failures are the same 7 as the baseline (SLA overdue in `desk-modules-services`, `hero-studio`, `site-nonce-navigation`, 2x `site-phone-header`, M35 frontend `admin-core`, M35 frontend `site` inline styles). No new failure. 4016 + 65 = 4081 |
| the six new files on a real PG17 server | NOT RUN (PGlite only) |

### What is still not covered over HTTP

* Global search, notification preferences and quiet-hours routes, emergency broadcast routes, the cron routes (outbox, M31, aira) with the secret header.
* Payroll bank CSV, library overdue CSV and student-intake CSV: permission and no-session checks only for payroll; library and intake not exercised (they use the same `tenantRoute` gate as the others, but no populated data was posted to them here).
* Real Supabase session, JWT expiry and Supabase MFA; hosted Storage; RLS evaluated against the Supabase `authenticated` role through PostgREST (service-role RPCs are what the routes use, which is also what the tests use).
* Real SMS, e-mail and WhatsApp providers.
* M35 frontend, M35 billing with M11, and M33 and M24 contracts: not implemented, nothing to test.


## S13 fix: campus-scoped student list and export

Migration `20261231000360_platform_student_list_campus_scoped.sql` (adds one function; recovery notes in its header). Version check: 115 distinct versions, 0 problems.

| Check | Result |
| --- | --- |
| Reproduction before the fix (first pass, `platform-http-exports`): main-campus principal's file held A-13 to A-16 | reproduced |
| `platform-http-student-campus.test.ts` (13 tests: 9 over HTTP on `/exports/students` and `/students`, 4 on the SQL function directly; two schools, two campuses in A, school-wide principal, main and north principals, teacher, parent, accountant, outsider) | PASS |
| `platform-http-exports.test.ts` S13 test flipped from "gap recorded" to "no north student in a main principal's file" (10 tests) | PASS |
| M3 student tests (`sprint1.test.ts`; its two `exportStudents` calls now pass the actor, every assertion kept), M27, M28, routes, multicampus suites (8 files, 139 tests, run together) | PASS |
| Real PostgreSQL 17, clean build and out-of-order upgrade, plus the new function on a populated two-school database (`platform-upgrade-path.pg`, 3 tests) | PASS |
| All real-PG files, serially, with a blanket empty M4 directory override: 25 files and 196 tests passed, 1 failed (`family-m04-concurrency`, phone race). The override is only meant for three files; the file alone without it: 15 of 15 PASS | PASS (see note) |
| `tsc --noEmit`, ESLint on changed files (0 errors) | PASS |
| full suite | 4094 passed, the 7 baseline failures only (see below) |

Cases proven: main cannot export north and north cannot export main; school-wide gets all 17 including the unplaced one; no B or C row for anyone; guessed campus ids (other campus, school B's campus, another school's campus, a made-up id, a non-uuid) never widen access; paging of 5 sums to exactly the 12 own rows with total 12; search for a north student looks identical to a search that found nothing; teacher, parent, accountant 403, no session 401; formula cells defused; no medical text or APAAR number in any file; direct RPC calls give the same results and the empty answer for another school, no membership, parent, null actor and an unmapped legacy scope; a suspended membership loses access on the next call; a student whose placement ended leaves the north principal's list.
Not changed or proven: student detail and guardian reads (still school-level, listed as open in the security review).

**Full suite (second run, quiet machine):** 4094 passed, 7 failed, 201 skipped (4302). The 7 failures are the unchanged baseline (SLA overdue in `desk-modules-services`, `hero-studio`, `site-nonce-navigation`, 2x `site-phone-header`, M35 frontend `admin-core`, M35 frontend `site` inline styles). No new failure. The first full run was starved by other processes on the machine (seven database suites hit their 1000-second hook timeouts); those seven files (140 tests) pass when run alone, and the second full run is clean apart from the baseline.


## S13 follow-up: student detail, guardian and Module 4 reads (branch `fix/s13-campus-scoped-related-reads`)

Migration `20261231000370_platform_student_related_reads_campus_scoped.sql`; details, routes and remaining paths in `S13_CAMPUS_SCOPED_READ_SECURITY.md`.

| Check | Result |
| --- | --- |
| `platform-http-student-reads.test.ts` (15) and `tests/unit/s13-scoped-reads-guard.test.ts` (3) | PASS |
| M3 `sprint1`, M4 (access, consent, contact change, directory, service, M19 portals, contact delivery), M27 and M28 HTTP, S13 list and export, M18 HTTP, run together | PASS (223 tests) |
| Real PostgreSQL 17, all `*.pg.test.ts` serially | PASS: 26 files, 198 tests, 0 skipped (23 files plus the 3 Module 4 files that need the empty M4 directory override); `platform-upgrade-path.pg` re-run after the last migration edit: 4 of 4 |
| `tsc --noEmit`, ESLint on changed files, migration versions (116, 0 problems) | PASS |
| Migration source guard (`migrations-guard`, 588 tests) | PASS. It first failed because the new migration revoked and granted five functions in one statement; the guard requires one statement per function, so the migration was changed (and one later run timed out under load, then passed) |
| Full suite (final run) | 4112 passed, 7 failed, 202 skipped (4321). Compared with the earlier 4094 passed, 201 skipped, 7 failed: +18 passed (the new tests), +1 skipped (the added real-PG test, which skips without a server), and the same 7 failures |


## Remaining student reads (branch `fix/s13-remaining-student-read-scope`, `d905bbea`)

- PASS `tsc`, ESLint (0 errors), migration version check (117, 0 problems), migration source guard and `tests/security`.
- PASS `tests/db/platform-http-remaining-reads.test.ts` (24): credentials, gate, chatbot wards, fee receipt print, fee dues.
- PASS `tests/db/platform-http-student-probe.test.ts` (13 routes). Before the fixes 3 failed: library no-dues (P1), competencies, alumni from-student.
- PASS real PostgreSQL 17 serial: 26 files, 198 tests, including `platform-upgrade-path.pg` and the new `remaining-reads-scope.pg` (function grants and fail-closed). The three Module 4 files ran with `M04_MIGRATIONS_DIR` set to an empty directory.
- Full suite: 4148 passed, 203 skipped, 8 failed. Seven are the baseline failures by name (desk-modules-services SLA overdue, hero-studio, site-nonce-navigation, 2× site-phone-header, admin-core, site inline style). The eighth, `campus-helpdesk-m38` "sets first-response and resolution due times", varies by seconds per run and appears wall-clock dependent; not proven unrelated on the base commit (EXTERNALLY UNVERIFIED).
- NOT RUN: roster and card print loaders across campuses; certificate lists and downloads; chatbot RAG, citations and streaming.
