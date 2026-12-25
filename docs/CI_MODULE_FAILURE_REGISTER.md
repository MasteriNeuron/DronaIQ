# Module failure register

What this shows: each module's runs, the local check of its current branch tips, and the module's test files inside the full Candidate 1.2 suite (commit `5868eac7`, Node 26, local PostgreSQL). What it does **not** show: a fresh review of migrations, SQL functions, routes, guards, RLS or screens module by module. Those were not re-reviewed in this audit. "Checks asked for" are covered only as far as the listed tests exercise them.

A test file can count for more than one module. Test files are matched by name.

| Module | Branches in runs | Runs: final state | Tips: typecheck and migration guards | Candidate tests: passed / skipped / failed (files) | Checks asked for in the brief |
|---|---|---|---|---|---|
| M01 Website | 1 | BLOCKED_BY_GITHUB_BILLING: #140, #206 | 1/1 pass | 297 / 0 / 0 (28) | - |
| M02 Admissions | 2 | CANCELLED_BY_GITHUB: #120<br>BASELINE_FAILURE_CONFIRMED: #121<br>BLOCKED_BY_GITHUB_BILLING: #207 | 1/1 pass | 43 / 0 / 0 (3) | lead pipeline, handoff, enrolment, stages, permissions |
| M03 Student information | 1 | BLOCKED_BY_GITHUB_BILLING: #145, #208 | 1/1 pass | 106 / 0 / 0 (6) | - |
| M04 Parent and guardian | 3 | BLOCKED_BY_GITHUB_BILLING: #146, #143, #144, #141<br>BASELINE_FAILURE_CONFIRMED: #117 | 3/3 pass | 245 / 12 / 0 (16) | link lifecycle, custody, maker-checker, verification, isolation |
| M05 Academic management | 1 | BLOCKED_BY_GITHUB_BILLING: #148, #209 | 1/1 pass | 53 / 0 / 0 (3) | - |
| M06 Curriculum and lessons | 1 | BLOCKED_BY_GITHUB_BILLING: #149, #210 | 1/1 pass | 5 / 0 / 0 (1) | - |
| M07 Timetable | 1 | BLOCKED_BY_GITHUB_BILLING: #151, #211 | 1/1 pass | 4 / 0 / 0 (1) | - |
| M08 Attendance | 1 | BLOCKED_BY_GITHUB_BILLING: #152, #212 | 1/1 pass | 4 / 0 / 0 (1) | - |
| M09 Examinations | 1 | BLOCKED_BY_GITHUB_BILLING: #153 | 1/1 pass | 272 / 1 / 0 (8) | - |
| M10 Results | 2 | BLOCKED_BY_GITHUB_BILLING: #155, #213<br>BASELINE_FAILURE_CONFIRMED: #113 | 1/1 pass | 30 / 0 / 0 (3) | atomic recalculation, concurrency, locking, publication, report cards |
| M11 Fees | 2 | BASELINE_FAILURE_CONFIRMED: #114<br>BLOCKED_BY_GITHUB_BILLING: #156, #214 | 1/1 pass | 60 / 0 / 0 (5) | receipt posting, refunds, waivers, no double journal |
| M12 Finance and accounting | 2 | BASELINE_FAILURE_CONFIRMED: #115<br>BLOCKED_BY_GITHUB_BILLING: #158, #215 | 1/1 pass | 97 / 0 / 0 (6) | ledger, double entry, reversal idempotency |
| M13 HR and payroll | 2 | BASELINE_FAILURE_CONFIRMED: #111<br>BLOCKED_BY_GITHUB_BILLING: #159, #216 | 1/1 pass | 24 / 0 / 0 (3) | payroll generation and approval, salary, accounting link |
| M14 Recruitment | 2 | BASELINE_FAILURE_CONFIRMED: #112<br>BLOCKED_BY_GITHUB_BILLING: #160, #217 | 1/1 pass | 73 / 0 / 0 (5) | stage transitions, employee handoff |
| M15 Transport | 4 | BASELINE_FAILURE_CONFIRMED: #119, #124, #126, #122<br>BLOCKED_BY_GITHUB_BILLING: #162, #163, #218 | 1/1 pass | 99 / 0 / 0 (8) | guardian access, routes, boarding, campus scope, RLS |
| M16 Library | 3 | BLOCKED_BY_GITHUB_BILLING: #136<br>BASELINE_FAILURE_CONFIRMED: #123, #118 | 1/1 pass | 210 / 4 / 0 (9) | loan and return, guardian limits, storage |
| M17 Inventory and procurement | 2 | NO_FAILURE_REPRODUCED: #129, #131<br>SUPERSEDED_BY_NEWER_COMMIT: #132<br>BASELINE_FAILURE_CONFIRMED: #135 | no never-run branch | 165 / 0 / 0 (8) | stock movement, receipt idempotency, finance handoff |
| M18 Communication | 1 | BASELINE_FAILURE_CONFIRMED: #125, #133 | no never-run branch | 183 / 0 / 0 (13) | outbox, templates, consent, delivery, consumers, duplicates |
| M19 Parent and student portals | 2 | BLOCKED_BY_GITHUB_BILLING: #164, #137 | 2/2 pass | 21 / 4 / 0 (2) | visibility |
| M20 Teacher portal | 2 | BLOCKED_BY_GITHUB_BILLING: #138, #139 | 2/2 pass | 73 / 0 / 0 (4) | duties, permissions, cross-campus denial |
| M21 Reception and visitors | 1 | BLOCKED_BY_GITHUB_BILLING: #142 | 1/1 pass | 142 / 0 / 0 (7) | visitor and gate lifecycle |
| M22 Medical and welfare | 2 | BLOCKED_BY_GITHUB_BILLING: #147, #166, #219 | 2/2 pass | 68 / 4 / 0 (6) | record protection, segregation |
| M23 Facilities | 2 | BLOCKED_BY_GITHUB_BILLING: #168, #220, #150 | 2/2 pass | 58 / 0 / 0 (4) | work orders |
| M24 Events and activities | 3 | BLOCKED_BY_GITHUB_BILLING: #154, #170, #221<br>GENUINE_DEFECT_REQUIRES_FIX: #116 | 2/2 pass | 56 / 5 / 0 (9) | visibility, campus access, legacy attribution |
| M25 Documents and certificates | 1 | BASELINE_FAILURE_CONFIRMED: #134 | no never-run branch | 140 / 4 / 0 (11) | ownership, private URLs |
| M26 Analytics | 2 | BLOCKED_BY_GITHUB_BILLING: #202, #157 | 2/2 pass | 89 / 0 / 0 (4) | tenant and campus scope, privacy thresholds |
| M27 Identity and access | 2 | BLOCKED_BY_GITHUB_BILLING: #161, #200 | 2/2 pass | 157 / 0 / 0 (6) | authorisation, capability checks |
| M28 Multi-campus and trust | 5 | NO_FAILURE_REPRODUCED: #127, #130<br>CANCELLED_BY_GITHUB: #128<br>BLOCKED_BY_GITHUB_BILLING: #201, #196, #197<br>SUPERSEDED_BY_NEWER_COMMIT: #132<br>BASELINE_FAILURE_CONFIRMED: #135 | 3/3 pass | 236 / 0 / 0 (17) | campus scope, server-action defences, cross-tenant aggregation |
| M29 Workflow governance | 2 | BLOCKED_BY_GITHUB_BILLING: #165, #171, #222 | 2/2 pass | 70 / 0 / 0 (5) | definitions, approvals |
| M30 Integrations | 2 | BLOCKED_BY_GITHUB_BILLING: #167, #203 | 2/2 pass | 88 / 0 / 0 (6) | webhook auth, credentials, retry, idempotency |
| M31 Hostel | 2 | BLOCKED_BY_GITHUB_BILLING: #169, #173, #223 | 2/2 pass | 51 / 0 / 1 (3) | residence access |
| M32 Cafeteria and POS | 2 | BLOCKED_BY_GITHUB_BILLING: #172, #174, #224 | 2/2 pass | 49 / 0 / 0 (3) | POS transactions |
| M33 Alumni | 2 | BLOCKED_BY_GITHUB_BILLING: #175, #176, #225 | 2/2 pass | 99 / 0 / 1 (6) | consent |
| M34 Safeguarding | 2 | BLOCKED_BY_GITHUB_BILLING: #177, #185, #188, #226 | 2/2 pass | 77 / 0 / 0 (4) | case isolation |
| M35 Extended day and clubs | 1 | BLOCKED_BY_GITHUB_BILLING: #180, #192, #204 | 1/1 pass | 39 / 0 / 0 (5) | handover replay |
| M36 IT assets | 2 | BLOCKED_BY_GITHUB_BILLING: #178, #181, #227 | 2/2 pass | 84 / 0 / 0 (4) | authorisation |
| M37 Accreditation | 2 | BLOCKED_BY_GITHUB_BILLING: #179, #183, #228 | 2/2 pass | 59 / 0 / 0 (3) | evidence governance |
| M38 Helpdesk | 2 | BLOCKED_BY_GITHUB_BILLING: #182, #184, #229 | 2/2 pass | 110 / 0 / 0 (6) | SLA, ticket permissions |

## Known module defects

The table above is from the run at `5868eac7`. The final run at `748c3560` had no failures (5,496 passed, 22 skipped).

| Module | Defect | State |
|---|---|---|
| M35 | Append-only guards stop any school being deleted | **Open** |
| M13 | Concurrency script fails in its cleanup | Open, also on its own branch |
| M10, M11, M12 | Standalone concurrency scripts only skip | Open: not run |
| M15 | One script expects Module 4 absent; one school-deletion check fails through the M35 defect | Open on the candidate |
| M24 | `.omit()` load failure on the old Copilot tip | Superseded by the later M24 branch |
| M12 | Finance anomaly test depends on time of day | Fixed on both repair branches |
| M31, M33 | Two tests used the UTC date | Fixed on the candidate repair branch; module branches still carry the old lines |
| M16 | Lock-order negative control could miss its deadlock | Window widened |
| M02 and others | Candidate 1.2 had dropped three fixes from `main` | Restored |
| M20 | Lint error in the teacher student-details page | Fixed on the candidate repair branch |
