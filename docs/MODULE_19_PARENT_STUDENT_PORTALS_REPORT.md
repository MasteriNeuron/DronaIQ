# Module 19: Parent and Student Portals, implementation report

Branch `feat/m19-parent-student-portals-claude`, based on `feat/m16-library-complete-claude` (`a8a83fe9`). Not merged, not deployed, no migration applied to any real database. All data used in tests is synthetic.

## What existed and was reused
Parent and student dashboards, `/portal/parent/{fees,transport,preferences}`, `/portal/documents`, `/portal/library` (M16), and the module APIs for attendance, report cards, exams, homework, payments, messages, notifications, announcements, transport, desk tickets, certificates, classroom links and calendar. None was rebuilt. The admin console was not changed.

## What was missing and is now built
1. **One family access rule in the database** (`private.family_access`, migration `20261222000080_family_portals_m19.sql`). A student may see their own record. A parent needs an active parent membership and a guardian link. If Module 4 is installed, its verdict (`private.fam_access_reason`, per category: attendance, results, report cards, fees, timetable, homework, transport, ...) decides: custody orders, restrictions, pending or revoked links all stop access, and an error in the check fails closed. Without M4 the plain link is enough, so nothing regresses. The 403 never says why.
2. **Existing reads now follow the rule**: `portal_parent`, `attendance_my_summary`, `sis_children_for_user`, `transport_parent_summary`, homework, exam results and report cards, fee dues and orders, classroom links, and complaint filing for a child (`lib/modules/scope.ts`, exams, homework, payments-refunds, classroom-links, complaints).
3. **Family API** (`/api/v1/family/*`): `children`, `overview`, `timetable`, `exams`, `leave`, `leave/[id]/cancel`, `leave/review`, `leave/[id]/decide`. Every call re-checks the child in the database; a swapped `student_id` gives 403.
4. **Leave workflow** (a real gap: `/api/v1/leave` is staff HR leave only). New table `student_leave_requests` (RLS forced), idempotent create, overlap and date rules, cancel by the sender while pending, review by the school office (campus scoped, M28) or the child's class teacher, notification to the guardian (M18 `notify`), audit rows. A suspended campus gives 409 `campus_suspended`.
5. **Screens**: shared child switcher (the remembered child is used only if the server's list contains it); parent and student sections overview, timetable, attendance (month calendar), exams and report cards, homework and learning links, leave (parents apply and cancel, students read), requests and complaints with certificate tracking, profile. Pages `/portal/{parent,student}/[section]`, staff review at `/portal/{principal,teacher}/student-leave`. Nav entries added. Fees, transport, preferences, documents and library link to their existing pages.

## Security behaviour
Parents see only linked children the rule allows, per information type. Revoked, pending, disputed or custody-restricted links disappear from the list, and from every API that reads that child. Students never see a sibling or switcher. Staff roles get 403 on parent endpoints. Tenant comes from the session, never the request. All family functions are `service_role` only.

## Test results (actual)
| Check | Result |
|---|---|
| `tests/db/family-m19-portals.test.ts` (PGlite, 21) | PASS |
| `tests/db/family-m19-module4.pg.test.ts` (real PG17 + real M4 migrations, 4) | PASS |
| Real-PG suites incl. M16 (7 files, 130 tests) | PASS |
| `tests/family-ui.test.ts` (UI logic, route contract, nav, render, service error mapping, 48) | PASS |
| `tests/security` | PASS (343) |
| Full vitest | 2638 pass, 6 FAIL: all baseline (also fail on the base branch): overdue SLA, nalanda-seed operational scanner (date dependent), hero-studio, site-nonce-navigation, site-phone-header x2 |
| `tsc --noEmit` | PASS |
| ESLint (changed areas) | PASS, 0 problems |
| `scripts/check-migration-versions.mjs` | PASS (81 versions) |
| Migration replay with M4 on PG17 | PASS (applied by the real-PG suites) |
| `next build` (with local-only turbopack edits, reverted) | PASS |
| Browser click-through of the eight journeys | NOT RUN: needs a Supabase Auth stack with a signed-in session, not available here |

## The eight journeys: what covers each
1. Login, children, switch: `family_children_v1` tests, child-choice test, render test. 2. Attendance, timetable, results: child-scoped read tests, UI route contract. 3. Fees: dues and orders follow the rule (existing M11 screens, rule tests). 4. Documents: existing M25 page, linked. 5. Communication and leave: full leave workflow tests plus complaint filing. 6. Student dashboard, timetable, attendance: student `self` tests. 7. Assignments, results, library: homework and exam scope tests; library is M16's own tested page. 8. Foreign child or campus: id-swap denial on every read, custody and revoke cases, suspended campus, wrong campus 42501. All covered by DB/service tests, not by a browser.

## Remaining external dependencies
Module 4 is not merged here: custody and verification rules apply only when M4's migrations are present (verified against the real M4 migrations on PG17). M28 campus scope likewise. Live Supabase Auth, push/email delivery of leave notices, and a browser run are EXTERNALLY UNVERIFIED. Parent contact-detail editing is not offered (details are school-verified); the profile points to the office and to existing preferences. Announcements, events and notifications stay on the existing dashboard sections.
