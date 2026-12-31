# DronaIQ — Remaining student-data access: security report

> **Candidate 1.2 note:** this branch's migration is `20261231000450` in the integrated tree (`000400` was already taken by Candidate 1.1). Same SQL. References to `000400` below describe the S13 branch.

Branch `fix/s13-remaining-student-read-scope`, from `fix/s13-campus-scoped-related-reads` (`7b8ec6da`). Code commit `d905bbea`. The per-path decisions are in `docs/DRONAIQ_REMAINING_STUDENT_DATA_ACCESS_INVENTORY.md`. Synthetic data only. No hosted database, deployment, merge, PR or notification was involved.

**Not a claim of platform-wide campus isolation.** Each path has an explicit decision in the inventory (remediated, verified, unverified or blocked); the unverified list is real and is below.

## 1. Read this first: migration version collision (not fixed here)

My earlier pushed branches added `20261231000360_platform_student_list_campus_scoped.sql` and `20261231000370_platform_student_related_reads_campus_scoped.sql`. Other remote branches already use those versions for different migrations:

- `origin/feat/dronaiq-platform-assurance-claude-code` (`a9b0056a`) has `20261231000360_platform_media_key_guard.sql`.
- `origin/integration/dronaiq-backend-trial-candidate-1` already moved the list migration to `…360` and its media-key guard to `…370` and added `…380_platform_transport_parent_summary_guard`. My pushed `…370_platform_student_related_reads_campus_scoped` therefore collides with its `…370_platform_media_key_guard`.

Neither version has been applied to any shared database that I know of (I have no hosted access, so this is **unverified**). I did not rename the already-pushed migration. This branch adds its migration at `20261231000400`, above everything seen. Before any of these branches merge, someone with authority has to settle the order (a rename of the unapplied `…370` is the likely fix) and confirm no environment ran either file. Local check on this branch: `node scripts/check-migration-versions.mjs` → 117 distinct versions, 0 problems.

## 2. Findings and what changed

| # | Path | Severity | Before | After | Test |
|---|---|---|---|---|---|
| 1 | Credentials issue, bulk, status, photo, list, roster, scan, scan log, print loaders | P1 | any staff with `credentials:manage` could issue, revoke, list, scan and print cards for every student, guardian and exam seat in the school; a scan returned name and class | out-of-scope subject = missing: 404 (issue, bulk all-or-nothing, status, photo), empty (list), unknown card (scan), omitted (scan log), dropped (print loaders, roster) | `platform-http-remaining-reads` (HTTP) |
| 2 | Gate student-pass list | P1 | principal / admin_staff / teacher saw every campus's passes with pickup person name and phone | filtered to the caller's campuses; school-wide sees all; pre-campus passes (no `campus_id`) visible to school-wide only | HTTP |
| 3 | Chatbot family context | P1 | a parent link of any status gave the assistant the child's timetable, homework and exams | `chatbot_family_wards_v1` applies the M4 rule: verified, not suspended, not disputed, not restricted; a non-ward id is 403 | DB + service, PGlite |
| 4 | Library no-dues (M16) | P1 | north student's loan and fine counts returned to a main-campus principal; missing id gave 404 | out-of-scope = `student not found` | differential probe |
| 5 | Fee dues | P1 | office roles saw dues of every campus | `sis_student_in_scope_v1` check; out-of-scope 404 | HTTP |
| 6 | Printable documents (fee receipt, report card, transfer certificate) | P1 | staff printed any campus's document by id | `staffScopeOk` first | HTTP-level loader test (fee receipt only) |
| 7 | Certificates lifecycle (create, read by id) | P1 | staff could create or read a request for any student | scope check; lists and downloads not audited | fake-db regression only |
| 8 | Academic competencies, alumni from-student | P2 | 403 for a north student vs 404 for a missing one | uniform 404 for staff roles | probe |

Not changed and not a defect found: Gate writes (M21 SQL enforces campus, custody and pickup rules; a guardian link is not an automatic pickup authorisation — `recv_pass_guard` requires a verified person), the nine other probed routes (welfare health, hostel ×2, cafeteria, extended-day safe accommodations, student-support guardian view, teacher student, medical profile and alert card), public card verification (unauthenticated by design).

## 3. Migration `20261231000400_platform_remaining_student_reads_scoped.sql`

Additive. Functions, all `security definer`, `search_path = ''`, executable by `service_role` only:

- `sis_students_in_scope_v1(tenant, actor, student_ids[]) → uuid[]`
- `sis_campus_scope_v1(tenant, actor) → {mode, campus_ids}`
- `credentials_in_scope_v1(tenant, actor, credential_ids[]) → uuid[]`
- `chatbot_family_wards_v1(tenant, user) → jsonb`
- `library_no_dues_v1` replaced (same signature and output; adds the scope check).

They call the existing `private.campus_scope_state`, `private.sis_student_in_scope`, `private.sis_guardian_in_scope` and `private.fam_access_reason`. No tables, columns or data change. Recovery: drop the four new functions, restore `library_no_dues_v1` from `20261219016003`, revert the TypeScript callers.

## 4. Behaviour kept

School-wide users keep full access; campus-limited users see their campuses; inactive memberships and ended placements lose access at once (the helpers read live state); other schools see nothing; a missing scope fails closed; the client's campus filter only narrows; authorised cross-campus duties are untouched (they are not part of these functions).

## 5. Test evidence

Run on this branch (machine is shared; a clock-dependent test failed, see 5.3).

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS (no output) |
| ESLint on changed code | PASS (0 errors, warnings only) |
| `check-migration-versions` | PASS (117 versions, 0 problems) |
| Migration source guard and `tests/security` | PASS |
| S13 list, export, related-read tests (`platform-http-student-reads`, `s13-scoped-reads-guard`) | PASS |
| New `platform-http-remaining-reads` (24 tests: credentials, gate, chatbot, fee receipt, fee dues) | PASS |
| New `platform-http-student-probe` (13 routes) | PASS after the fixes (3 failed before: library no-dues, competencies, alumni) |
| Credentials, gate, chatbot, payments, certificates, M25 suites | PASS |
| Real PostgreSQL 17, `tests/db/*.pg.test.ts` serial, incl. `platform-upgrade-path` and the new function-grant test | PASS: 26 files, 198 tests (the three Module 4 files need `M04_MIGRATIONS_DIR` set to an empty directory, and pass with it: 12 tests) |
| Full suite | see 5.3 |

### 5.3 Full suite

4148 passed, 203 skipped, 8 failed (baseline for this task: 4112 passed, 202 skipped, 7 failed). The seven baseline failures are the same by name: `desk-modules-services` (complaints SLA overdue), `hero-studio`, `site-nonce-navigation`, two in `site-phone-header`, `tests/unit/admin-core.test.ts`, `tests/unit/site.test.ts`. None was changed or suppressed.

The eighth, `campus-helpdesk-m38` "sets first-response and resolution due times from the policy", fails by a different amount of milliseconds on each run (7 s, 51 s, 45 s over 8 hours), so it depends on the wall clock (it uses the real current time with a business-hours calendar; the run date is 24 Dec 2026). The test file imports nothing this branch changed and the migration does not touch helpdesk objects, so I believe it is unrelated, but I did not prove it on the base commit. Treat as EXTERNALLY UNVERIFIED until rerun at a different time of day.

## 6. Unresolved or unverified

- Roster and card print loaders across campuses: no test (fixture has no enrolments).
- Certificate lists, downloads, batch routes; principal-level exams and homework; student-intake; chatbot knowledge/RAG audience, citations, streaming and sessions routes (no test added).
- `sis_children_for_user` still ignores link status (payments and portal use it).
- M4 mutations by id are not campus-checked in SQL.
- Passes created before campuses were recorded are hidden from campus-limited staff by design; they may need a backfill.
- Hosted databases: BLOCKED.
