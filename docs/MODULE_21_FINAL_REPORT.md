# Module 21: Reception and Visitor Management, final report

Branch `feat/m21-reception-visitors-claude`, built on `feat/m20-teacher-portal-frontend-claude` (`687a0552`). Pushed, no PR, not merged, migration not applied anywhere real. Synthetic data only.

## What was built

**Database** (`supabase/migrations/20261222000100_reception_visitors_m21.sql`, additive; the old gate migration is untouched)
- `gate_visitors` extended: campus, visit kind (walk-in, appointment, guardian visit, contractor, vendor, delivery), host, expected window, validity date, access zone, student and guardian link, pass code, normalised phone, restriction flag, decision and check-in/out people, cancel reason, evacuation state. New statuses: expected, pending host approval, checked in, checked out, denied, cancelled.
- `student_gate_passes` extended: campus, verified basis, authorization, OTP expiry and attempts. One open pass per student.
- New tables, all with row level security enabled and forced and service-role-only grants: `reception_blocklist`, `reception_pickup_handovers`, `reception_visit_documents`.
- 29 service-role-only functions `reception_*_v1` (visits, passes, restrictions, pickup, dashboard, emergency, analytics, documents, audit) and `private.recv_*` helpers.
- Two triggers that hold even against a direct write: a blocked person cannot be inserted, and a restricted visitor cannot be checked in without a principal's decision; a pickup pass cannot be created without a verified person, and a student cannot be marked exited without a handover record.

**API** `/api/v1/reception/*` (26 routes, `tenantRoute`, plugin `core.campus_ops`, permissions `campus_ops:gate` for the desk and `campus_ops:self_service` for hosts). The old `/api/v1/gate/*` visitor and student-pass writes now call the same service, so there is one rule, not two.

**Screens** `/portal/reception/[[...section]]` (dashboard, register, visitors and history, appointment calendar, approval queue, student pickup and handover, emergency list, restrictions, analytics, audit, my visitors for hosts) and the printable 100 x 70 mm badge at `/portal/print/visitor-pass/[id]`. Menu entries for principal and teacher.

## Rules the server enforces
- Tenant and campus: every call resolves the campus from M28; an object outside the caller's campus or school answers 404 (never 403), so existence is not revealed.
- Roles: reception and guards are `admin_staff`; approvals of restricted visitors, restrictions, audit and the non-code pickup methods need a principal; hosts see only their own visitors.
- Pickup: the person is chosen from a server-built list of verified guardians or active pickup authorizations, never typed. Verdict uses M3 `student_guardians.can_pickup`, and M4 `fam_access_reason` / `fam_pickup_authorizations` when those exist. The OTP is generated and hashed on the server and sent only to the guardian's in-app notification; the desk never sees it. The handover re-verifies the person at the moment of release. A refused pickup is audited.
- Privacy: ID numbers are never stored (type and last four digits only); phones are masked in lists; every action writes `dpdp_audit_logs`.
- Concurrency: one open visit per phone per campus, one open pickup per student, a single handover per pass, unique pass numbers and codes.

## The seven journeys
1. Pre-registered visitor, check-in, host notification, check-out: PASS (PGlite).
2. Walk-in, host approval, pass: PASS (PGlite).
3. Guardian visit with a verified child relationship: PASS (PGlite).
4. Pickup, authorized-person verification, handover record, including refusals for an unlinked person, a wrong code and a direct write: PASS (PGlite).
5. Contractor and delivery with campus-specific access: PASS (PGlite).
6. Emergency list and evacuation marking: PASS (PGlite).
7. Wrong role, wrong campus, wrong school, direct calls: PASS (PGlite and API contract tests).

## Test results

| Check | Result |
|---|---|
| Reception database test, PGlite (journeys, restrictions, role/campus/tenant attempts, validation) | PASS 49/49 |
| Reception concurrency and migration replay, real PostgreSQL 17, separate connections (6 simultaneous check-ins, 6 same-phone walk-ins, 18 simultaneous pass numbers, 6 pickup requests, 3 handovers, other-school actor, whole migration chain replayed) | PASS 7/7 |
| Reception UI logic, route contract (every screen call has a route file and method), menu links resolve, render with no inline `style=`, badge | PASS 54 |
| Reception service (error mapping, no leak on 403, blocked 409, refused pickup 403, validation) | PASS 6 |
| Security suites (`tests/security`, scoped table count now 270) | PASS 378 |
| `npx tsc --noEmit` | PASS |
| ESLint on every changed directory | PASS (0 errors) |
| `scripts/check-migration-versions.mjs` | PASS (83 versions, 0 problems) |
| `next build` (with the scratch edits for this worktree, reverted afterwards) | PASS |
| Full `vitest run` | 6 failures, all present before this module (see below) |
| Real M4 verdict path (`fam_access_reason`, `fam_pickup_authorizations`) | NOT RUN: the reception concurrency test does not load M4 |
| Browser click-through of the screens | NOT RUN: no Supabase Auth stack here |
| SMS, WhatsApp, push to the phone | NOT BUILT: only in-app notifications are real |

Pre-existing failures, unchanged: `desk-modules-services` (complaints SLA), `demo/nalanda-seed` (operational scanner), `hero-studio`, `site-nonce-navigation`, `site-phone-header` (2).

## Changes to other modules' files, and why
- `lib/modules/gate/service.ts` and the `app/api/v1/gate/**` write routes: delegate to the reception service so the old routes cannot bypass the new rules. They no longer read a client IP hash.
- `lib/demo/nalanda.ts`: the four demo pickup passes now carry a guardian and a verified basis, because the new rule rejects an unverified pass.
- `tests/ops-intelligence/ops-intelligence.test.ts`: its historic pass fixture loads with the guard switched off for that insert only, and its two checked-in visitors have different phones (the new one-open-visit-per-phone rule).
- `tests/security/migrations-guard.test.ts`: scoped table count 267 to 270.
- Menu files for principal and teacher: new entries.

## Remaining limitations
- No real SMS, WhatsApp or phone push for host arrival or the pickup code; there is no approved template. Delivery is in-app only.
- The M4 pickup path is written against M4's functions but has not been run here. Without M4 the verdict falls back to the M3 link with `can_pickup`.
- Early pickup does not update that day's attendance automatically.
- No browser click-through; the screens are verified by render, contract and logic tests.
- Merge must reconcile `tests/security/migrations-guard.test.ts` with M4 and M28 table counts.
