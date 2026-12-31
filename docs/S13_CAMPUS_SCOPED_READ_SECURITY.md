# S13 follow-up: campus-scoped student, guardian and enrolment reads

Branch `fix/s13-campus-scoped-related-reads`, based on `4bbab270` (the S13 list and export fix). Not merged, not deployed, no hosted migration applied.

## Rule

The database derives the boundary from the caller's own active membership (`private.campus_scope_state`, M27 role and status, M28 campus scope). A client-supplied campus id is never proof of access.

| Caller | Students | Guardians |
| --- | --- | --- |
| school-wide (wildcard scope, or no campus rows and not strict) | every student of the school, including an unplaced one | every guardian of the school, including one with no child yet |
| campus-scoped | only students whose current placement (`valid_to is null`) is one of their campuses | only guardians linked to at least one such student; child and link counts count only such students |
| no membership, suspended, parent or student account, unmapped legacy label, strict scope with no campus, another school, null actor | none | none |

A record outside the scope answers exactly like one that does not exist (404 for an id, an empty list for a search). Parent and student self-service routes (`/students/me`, `/guardians/me/children`, the parent portal) do not use these functions and are unchanged.

## Migration collision check

* The repository holds exactly one file with version `20261231000360`: `20261231000360_platform_student_list_campus_scoped.sql` (S13 list and export, commit `4bbab270`). `git log --all` and every local and remote ref show no second file with that version, and `scripts/check-migration-versions.mjs` reports 0 duplicates (116 versions now).
* The restricted-document signed-URL fix is `20261231000320_platform_restricted_document_url.sql` (second remediation pass). It is a different version, so there is no collision in this repository. If another checkout holds a different file also numbered `...360`, I could not find it: it is not on any branch or worktree I can read. Nothing here has been applied to any shared or hosted database (no access exists), so no applied history has been rewritten.
* New work uses the next free version, `20261231000370_platform_student_related_reads_campus_scoped.sql`. It only adds functions and replaces one (`list_fam_guardians`, same signature and shape), so it is forward-only and applies after every earlier migration, in a clean build and in the out-of-order Module 4 upgrade path (both tested on real PostgreSQL 17).
* Recovery: the header of the migration lists the six functions to drop and the one to restore (`list_fam_guardians` from `20261221000074`). No data changes.

## Affected routes and functions

| Route | Before | After |
| --- | --- | --- |
| `GET /api/v1/students/[id]` | `sis_get_student` (school-wide, medical notes included) | `sis_get_student_scoped_v1` (null outside scope); teacher section rule kept |
| `PATCH /students/[id]`, `POST /students/[id]/guardians`, `POST /students/[id]/enrollments` | school-wide | `sis_student_in_scope_v1` guard first, then 404 |
| `GET /api/v1/guardians` | `sis_list_guardians` (all guardians, all child counts) | `sis_list_guardians_scoped_v1` |
| `GET /api/v1/family/guardians` (M4 directory) | `list_fam_guardians` (all guardians, all link counts) | same function, now scoped; counts only in-scope links |
| `GET /api/v1/family/guardians/lists/[what]` (19 lists) | direct table read, school-wide | `fam_list_scoped_v1`: each list limited by its own student, guardian or link column |
| M4 routes taking a student id: relationships, contact plan, consent check and chain, household, relations, pickup check, emergency contacts, pickup requests, consent revoke, notices | school-wide | `sis_student_in_scope_v1` guard for staff (parents and students skip it, their own link rules apply) |
| M4 routes taking a guardian id: update, preferences (read and write), bind login, contact-change request | school-wide | `sis_guardian_in_scope_v1` guard for staff |
| enrolment reads | nested in student detail only (there is no separate enrolment read route in core SIS) | covered by the detail function |
| `GET /api/v1/students`, `GET /api/v1/exports/students` | already fixed in S13 (`sis_list_students_scoped_v1`) | unchanged |

A regression test (`tests/unit/s13-scoped-reads-guard.test.ts`) fails if any route calls the unscoped `sis.listStudents`, `sis.getStudent` or `sis.listGuardians`, or if the M4 listing reads the tables directly again. The unscoped functions remain for the bulk-import duplicate check only.

## Test results

| Check | Result |
| --- | --- |
| `platform-http-student-reads.test.ts`, 15 tests: HTTP on `/students/[id]`, its write routes, `/guardians`, `/family/guardians`, `/family/guardians/lists/links`, `/family/guardians/students/[id]/relationships`, `/family/guardians/[id]`, `/guardians/me/children`, `/students/me`; plus direct calls of the six functions; includes a test that the old unscoped functions still return the other campus (the leak that existed) | PASS |
| `s13-scoped-reads-guard.test.ts` (3) | PASS |
| Real PostgreSQL 17: clean build, out-of-order upgrade, S13 list, and the new functions on a populated database (`platform-upgrade-path.pg`, 4 tests) | PASS |
| All real-PG files serially: 23 files and 186 tests, plus the 3 Module 4 files that need the empty M4 directory override (12 tests) | PASS, 26 files, 198 tests, 0 skipped |
| M3 (`sprint1`), M4 (access, consent, contact change, directory, service, M19 portals, contact delivery), M27 (HTTP), M28 (HTTP), S13 list and export, M18 HTTP: run together | PASS (223 tests) |
| `tsc --noEmit`; ESLint on changed files; migration version check (116 versions, 0 problems) | PASS |
| Full suite (final) | 4112 passed, 202 skipped, 7 failed; the 7 are the verified baseline set (SLA overdue, hero-studio, site-nonce-navigation, 2x site-phone-header, admin-core, site inline styles) |

The 15 cases of the brief map to: 1, 2 student detail by guessed id; 3 school-wide and two-campus principal; 4 other school; 5 no membership; 6 suspended; 7 ended placement; 8 guessed campus ids (S13 test, and the guards ignore them); 9 and 10 guardian only at another campus and shared guardian (child counts 1 not 2, no other child in any body); 11 enrolment detail (function level, and the nested record); 12 nested student endpoints and write guards; 13 counts, search and paging; 14 parent and student self-service; 15 principal scoped to both campuses.

## Remaining unscoped read paths (not changed here)

* Other modules that accept a student id and are not core SIS or M4: `student-support/*`, `medical/*` (M22), `welfare/health`, `hostel`, `library/students/[id]/no-dues`, `cafeteria`, `alumni/profiles/from-student`, `academic/students/[id]/competencies`, `gate/student-passes`, `extended-day` (M35), `reception/students`, `teacher/students`, `credentials/roster`, `credentials/cards`. M22, M34 and M35 were verified campus-bounded over HTTP in the earlier pass; the others were not re-audited here and several read the `students` table directly with the service role (`lib/modules/credentials/cards.ts`, `lib/modules/gate/service.ts`, `lib/modules/chatbot/service.ts`, `lib/modules/certificates/sis-data-adapter.ts`, `lib/modules/transport-operations/bus-alerts.ts`). Each should be audited for the same rule.
* Module 4 mutations that take a link id, custody order id, case id, pickup id, consent or dispatch id (decide, revoke, suspend, restore, activate, cancel and similar) are not campus-checked. Their lists are scoped; acting on a guessed id still needs the staff permission, and the SQL role rules, but not a campus match.
* A campus-limited person cannot find a guardian who has no linked student yet (a fresh guardian before linking), because a guardian belongs to a campus only through a child. The creator gets the new id in the create response.
* `student-intake` lists and the intake CSV are school-wide (not touched).
* The `getStudent`, `listStudents` and `listGuardians` service methods still exist unscoped for system use; the guard test keeps routes off them.

## Status

| | |
| --- | --- |
| Implemented | migration `...370`, new service methods, route and Module 4 service guards |
| Tested with real PostgreSQL | yes (see above) |
| Tested over HTTP | yes, on PGlite with the real route handlers and the real permission gate; sign-in and storage replaced as described in the results document |
| Browser-verified | no |
| Remaining blockers | the audit list above; no hosted database exists to apply or verify the migration |
