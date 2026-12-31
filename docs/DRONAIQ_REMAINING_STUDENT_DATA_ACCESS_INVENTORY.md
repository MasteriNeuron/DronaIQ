# DronaIQ — Remaining student-data access inventory

> **Candidate 1.2 note:** this branch's migration is `20261231000450` in the integrated tree (`000400` was already taken by Candidate 1.1). Same SQL. References to `000400` below describe the S13 branch.

Branch `fix/s13-remaining-student-read-scope` (from `fix/s13-campus-scoped-related-reads` at `7b8ec6da`). Synthetic data only. No hosted database was touched.

This inventory covers the student-data read and write paths found after the S13 list, export, detail and guardian fixes (see `docs/S13_CAMPUS_SCOPED_READ_SECURITY.md`). It is **not** a claim of platform-wide campus isolation. Every path is classed as one of:

- **REMEDIATED** — changed in this branch and tested (the test is named).
- **VERIFIED** — read and, where stated, probed over HTTP; found already safe; no change.
- **UNVERIFIED** — read in code only, or not reached. No claim either way.
- **BLOCKED** — cannot be settled in this environment (named reason).

Severity: P0 highly sensitive cross-school or cross-campus exposure; P1 student detail, operational, guardian or chatbot disclosure across campuses; P2 inconsistent filtering, counts, existence signals; P3 refinement.

Common rule used for every fix: the caller's campus boundary is read from their own active membership by `private.campus_scope_state` (the M27/M28 helper). School-wide people keep full access, campus-limited people see their campuses, an inactive membership or an ended placement gets nothing, other schools get nothing, a missing or unmapped scope fails closed, and a student outside the boundary answers exactly like a student that does not exist. No second permission system was added.

## 1. The three modules named first

### 1.1 Credentials (ID cards, admit cards, QR cards)

This module is campus ID cards and admit cards (`campus_credentials`, `credential_scans`). It holds **no passwords, password hashes, tokens, OTPs or reset secrets**, and login accounts are not issued or reset here (that is M27 / account administration). The brief's secret-handling points therefore have nothing to protect in this module; they are covered by the existing M27 tests and were not re-tested here. A card's `code` is a printed/QR value, and it is returned only to staff who may see that student.

| Path | Data | Tables / functions | Service role | AuthN / AuthZ | Campus scope (before → after) | Severity | Status |
|---|---|---|---|---|---|---|---|
| `POST /credentials` (issue) | card for a student, guardian, exam seat | `campus_credentials`; `sis_student_in_scope_v1`, `sis_guardian_in_scope_v1` | yes | `credentials:manage`, plugin `core.campus_ops` | none → student/guardian must be in scope; else 404 same as missing | P1 | REMEDIATED — `platform-http-remaining-reads` |
| `POST /credentials/bulk` | up to 500 cards | same; `sis_students_in_scope_v1` | yes | same | none → all-or-nothing: one out-of-scope id refuses the batch, nothing is issued | P1 | REMEDIATED — same test |
| `PATCH /credentials/[id]` (revoke/lost), `…/photo` | change a card by guessed id | `credentials_in_scope_v1` | yes | same | none → out-of-scope card answers like a missing card | P1 | REMEDIATED — same test (status unchanged in DB) |
| `GET /credentials?subject_type&subject_id` | a person's card history | same | yes | same | none → empty list, identical to "no cards" | P1 | REMEDIATED — same test |
| `GET /credentials/roster` | students of a class with card/photo state | `student_enrollments`, `students`; `sis_students_in_scope_v1` | yes | same | none → filtered to scope | P1 | REMEDIATED in code; **UNVERIFIED end to end** (fixture has no enrolments; only the batch function is tested) |
| `POST /credentials/scan` | name, class, verdict for a scanned code | `campus_credentials`, `credential_scans` | yes | `credentials:scan` | none → out-of-scope card is treated as an unknown card (no name or class) | P1 | REMEDIATED — same test |
| `GET /credentials/scans` | scan log | `credential_scans` | yes | `credentials:manage` | none → scans of cards the caller cannot see are left out | P2 | REMEDIATED — same test |
| Print pages `portal/print/cards/*` (`lib/modules/credentials/cards.ts`) | printable ID/admit cards for a student, class, term | `students`, `campus_credentials` | yes | `requireCardOffice` | none → `viewerUserId` set by `requireCardOffice`; students outside scope are dropped | P1 | REMEDIATED in code; no-regression unit tests pass (`cards-loader`); **UNVERIFIED across campuses** (no test seeds campus placements for these loaders) |
| `GET /api/verify/[code]` (public verify) | minimal validity fields | `campus_credentials` | yes | none by design | n/a (a card holder shows the card) | — | VERIFIED by code reading; intentional; no change |

Cache/export: none found for cards. Print pages render on demand.

### 1.2 Gate

| Path | Data | Tables / functions | Service role | AuthN / AuthZ | Campus scope | Severity | Status |
|---|---|---|---|---|---|---|---|
| `GET /gate/student-passes` (principal, admin_staff, teacher) | pass number, student id, guardian id, pickup person name/phone, relationship, status | `student_gate_passes` (has `campus_id`); `sis_campus_scope_v1` | yes | `campus_ops:self_service` then role branch | tenant only → filtered to the caller's campuses; school-wide sees all | P1 | REMEDIATED — `platform-http-remaining-reads` (main principal sees GP-1/GP-2 only, north admin_staff sees GP-14/GP-15 only, school-wide sees all; guessed north `student_id` equals missing) |
| same, parent / student | own children / self | `student_guardians`, `students` | yes | role branch | family scope (not a staff campus scope) | — | VERIFIED by code reading; unchanged. Note it reads the link without the M4 access state — see 4.2 |
| `POST /gate/student-passes`, `…/[id]/approve`, `…/[id]/exit` | create, approve, release | `reception.pickups.*` SQL (M21) | yes | M21 functions | enforced in SQL by `private.recv_student_ok`; M4 custody and M35 pickup rules in SQL | — | VERIFIED — M21, M4 and M35 suites pass unchanged (see report). A guardian link is not an automatic pickup authorisation: the SQL requires a verified person (`recv_pass_guard`) |
| `/gate/visitors*` | visitor records | `gate_visitors` | yes | M21 | visitor data, not student data | — | VERIFIED (out of scope of student reads) |

Passes created before campuses were recorded have no `campus_id`. A campus-limited person does **not** see them (fail closed); school-wide staff do. This is tested. If a school wants old passes visible to campus staff they need backfilling by an administrator; no data is changed here.

### 1.3 Chatbot

| Path | Data | Source | Authorization | Status |
|---|---|---|---|---|
| Student context for the assistant (`resolveAuthenticatedStudentScope`) | child's name, class, timetable, homework, exams | server identity only; `chatbot_family_wards_v1` (M4 rule `fam_access_reason`) | a parent gets only children whose link is verified, not suspended, not disputed, not restricted by an order; a requested id that is not such a child is 403 with the same message as any non-ward | **REMEDIATED (P1)**. Before: any `student_guardians` row counted, so a revoked, pending, disputed or suspended guardian still got the child's timetable, homework and exams through the assistant. Tests: suspended, revoked, pending, disputed and inactive-guardian cases return no student context; guessed other-campus and nonexistent ids are 403 |
| Tool allow-list (`tool-router.ts`) | holidays, notices, exam schedule; family roles also homework, timetable | by role | staff tools contain no student records; no M22 medical or M34 safeguarding tool exists | VERIFIED by code reading (no test added for the absence of tools) |
| Sessions routes | conversation history | `user_id` and `scope='authenticated_portal'` filter | own sessions only | VERIFIED by code reading; **UNVERIFIED** by test here |
| Knowledge base / RAG, citations, streaming | school documents by audience | `knowledge_documents` / chunks | audience filter | **UNVERIFIED** — not audited line by line in this pass; documents are school-level, not per-student, but I did not prove an out-of-scope student's name cannot reach a document. Not claimed safe |
| Caches | — | no application cache of student context found (only a provider prompt-prefix comment) | — | VERIFIED by search; nothing to re-authorise |

Because the ward list is now read from the database on every request, a permission change (revoked link, suspension) applies on the next message. Stored conversations are not re-authorised retroactively; they contain only what the assistant was allowed to show at the time.

## 2. Findings from the all-routes differential probe

`tests/db/platform-http-student-probe.test.ts` asks, for 12 routes that take a student id, as a main-campus principal: a north-campus student, a nonexistent id, and an own-campus student; then the north student as school-wide principal. "Safe" means the north answer equals the missing answer (status and body, ids scrubbed) and shows nothing of the north student.

| Route | Result before | Severity | Status |
|---|---|---|---|
| `GET /library/students/[id]/no-dues` (M16) | **200 with the north student's loan and fine counts**; missing id gave 404 (also an existence oracle). `library_no_dues_v1` checked only tenant and existence | P1 | REMEDIATED — `library_no_dues_v1` replaced to call `private.sis_student_in_scope`; probe passes |
| `GET /academic/students/[id]/competencies` | north 403 vs missing 404 (existence and campus oracle; no data) | P2 | REMEDIATED — route guard for staff roles, uniform 404 |
| `POST /alumni/profiles/from-student/[id]` | north 403 vs missing 404 | P2 | REMEDIATED — route guard, uniform 404 |
| `GET /welfare/health/[studentId]` (M26) | indistinguishable | — | VERIFIED (probe) |
| `GET /hostel/students/[id]/overview`, `…/history` | indistinguishable | — | VERIFIED (probe) |
| `GET /cafeteria/students/[id]/meals` | indistinguishable | — | VERIFIED (probe) |
| `GET /extended-day/students/[id]/safe-accommodations` (M35) | indistinguishable | — | VERIFIED (probe) |
| `GET /student-support/students/[id]/guardian-view` | indistinguishable | — | VERIFIED (probe) |
| `GET /teacher/students/[id]` (M20) | indistinguishable | — | VERIFIED (probe) |
| `GET /medical/students/[id]/profile`, `…/alert-card` (M22) | indistinguishable | — | VERIFIED (probe) |

The probe proves "indistinguishable from missing for one north student and one main-campus principal". It is not a proof for every role or every query parameter.

## 3. Other paths found by searching the repository

| Path | What it reads | Finding | Severity | Status |
|---|---|---|---|---|
| `GET /payments/dues?student_id` (`lib/modules/payments-refunds/dues.ts`) | invoices, payments, open orders, student name and class | office roles (super_admin, principal, admin_staff, accountant) could read any student of the school regardless of campus | P1 | REMEDIATED — `assertCanSee` now calls `sis_student_in_scope_v1`; HTTP tests (north = missing; own campus 200; school-wide any) |
| Printable documents `lib/print/load.ts` (fee receipt, report card, transfer certificate; payslip unchanged) | student name, admission no, class, fees, results | staff print by document id for any campus | P1 | REMEDIATED — `staffScopeOk` check before the role rule; tested for fee receipts (main principal: own student yes, north no, school-wide yes). Report-card and transfer-certificate use the same guard but were **not** separately tested |
| Certificates lifecycle (`lib/modules/certificates/lifecycle-service.ts`) | snapshot of name, date of birth, guardian names into a certificate | principal, admin_staff and teachers could create a certificate request for any student; principals could read any request by id | P1 | REMEDIATED for create (`assertSubjectAuthority`) and read-by-id (`assertRequestReadAccess`) — **UNVERIFIED across campuses** (existing suites pass with a stand-in; no cross-campus test). Request **lists**, artifact downloads and batch/bulk certificate routes were **not** audited and remain UNVERIFIED |
| Exams / report cards (`lib/modules/exams/service.ts`) | marks and enrolments by section | teachers: M20 campus check present. Principals/admin: section-based, and sections carry no campus column | — | UNVERIFIED for principals (no campus model on sections; needs a design decision, not changed) |
| Homework submissions | by assignment and enrolment | student own record; admin roles by section | — | UNVERIFIED for admin roles (same reason) |
| `lib/modules/scope.ts`, `classroom-links` | caller's own sections / children | own identity only | — | VERIFIED by code reading |
| `lib/modules/welfare/service.ts`, `transport-operations/bus-alerts.ts`, `app/api/cron/student-support/route.ts` | guardian alert fan-out, system jobs | server-initiated, no caller to scope; send no real notifications in tests | — | UNVERIFIED (system jobs; not exercised) |
| `lib/modules/alumni/service.ts` `review` | existence check of a student id by an alumni administrator | only checks the id exists in the school | P3 | UNVERIFIED / open (minor) |
| `app/portal/parent/page.tsx`, `app/portal/student/page.tsx` | own children / self | identity-based | — | VERIFIED by code reading. The parent page reads children with `sis_children_for_user`, which does not apply M4 access state (see 4.2) |
| `student-intake` | school-wide intake registry | not touched; school-wide by design | — | UNVERIFIED |

## 4. Open items (not fixed, not claimed)

1. **M4 mutations by link, custody order, case, pickup or dispatch id** are not campus-checked in SQL. Carried forward from the previous task; unchanged.
2. **`sis_children_for_user` ignores link status** and is used by payments and the portal pages. A revoked guardian can still see dues for the child through the portal. The chatbot is fixed; this broader self-service function is not changed here (changing it touches every family screen and needs its own decision).
3. Certificate lists, downloads and batch routes; principal-level exams and homework reads; student-intake; chatbot RAG audience and citation handling; sessions routes (tests): UNVERIFIED as above.
4. **Migration version collision** (see the security report): this branch adds `20261231000400`, but earlier pushed branches already hold two colliding versions (`…360`, `…370`) with `feat/dronaiq-platform-assurance-claude-code` and the backend candidate. Not resolved here.
5. Hosted database state is not known; nothing was applied there. BLOCKED.
