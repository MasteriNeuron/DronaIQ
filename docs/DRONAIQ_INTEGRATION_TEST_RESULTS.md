# DronaIQ — Integration Test Results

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
**NOT written in this pass** (still covered only at the database or service level): CSV export permissions, global search, M18 notification status routes, M27 permission and revocation routes, M28 tenant and campus isolation routes, M35 pickup against M4 over HTTP, M38 requester and internal-note privacy over HTTP.
