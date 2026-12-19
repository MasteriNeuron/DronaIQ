# Module 9 (Examinations & Assessments) — Final Completion Report

Branch `feat/m09-examinations-agent02`. Scope: backend and database only. Module 10 contract `exam-results-handoff.v1` is unchanged. Modules 1, 10, 25 and other agents' worktrees were not touched. The final commit is the one that adds this file (`git log -1`).

## 1. What exists

| Slice | Migration | Content |
|---|---|---|
| 1 | 048 | marks ledger, locks, moderation, Results handoff |
| 2 | 049 | exam configuration and scheduling |
| 3 | 050 | venues, seating, invigilation |
| 4 | 051 | registration, eligibility, exceptions, admit cards |
| 5 | 052 | question bank, blueprints, deterministic papers |
| **6** | **053** | attendance, incidents, malpractice, rubrics, re-evaluation, demotion cleanup, results readiness |
| **6** | **054** | supplementary/improvement, OMR, board export, external adapters + outbox, event consumers |

Slice 6 adds 28 tables (tenant total 252), 44 RPCs (all `service_role` only, `search_path=''`), 45 API routes under `app/api/v1/exams/`, `lib/modules/exams/operations.ts`, 16 permissions in `lib/auth/rbac.ts`, 6 events in `lib/plugins/registry.ts`.

### Capability map (assignment items 1–11)

1. **Attendance / absence / incidents** — `mark_exam_attendance` (batch, all-or-nothing, append-only event log, corrections after finalisation need a reason), `finalise_exam_attendance` (emits `examination.attendance.finalised`), `report_exam_incident` / `update_exam_incident` (high and critical cannot be resolved by the reporter).
2. **Malpractice** — cases `MP-xxxxxx`, investigator assignment, private append-only evidence (no URLs), decision, appeal, penalty applied through the marks ledger, close. Separation of duties: reporter ≠ investigator ≠ decider; appeal decided by someone who has not decided; penalty applied by someone other than the decider. A BEFORE INSERT trigger on `exam_results_handoffs` holds the Results handoff while any case is open (the v1 payload function is untouched). Visibility: management only; evidence principal only; none for students, parents, teachers.
3. **Rubrics** — versioned, author ≠ approver, immutable once approved, level-checked or free scoring, idempotent evaluation with append-only revisions, application to marks by a second person.
4. **Re-evaluation / retotal / script verification** — per-term policy window, per-student limit, optional fee reference, candidate/guardian identity proven inside the database (`exam_acts_for_student`), a re-evaluation is never routed to the last person who entered the marks or to the requester, approver ≠ requester ≠ evaluator, stale guard on mark version, ledger-versioned change, append-only history.
5. **Supplementary / improvement** — policy (author ≠ activator), requires finally-locked source marks, failed/absent (supplementary) or passed (improvement), attempt limit counting recorded outcomes, uses the Slice 4 registration, marks policies `replace`, `best_of`, `cap_at_pass`.
6. **OMR** — bubble data in (no image processing), versioned templates (author ≠ approver), idempotent sha-checked batches, flags (unknown/duplicate/missing roll, blank sheet, multiple/invalid marks, unknown set), flagged sheets resolved by someone other than the ingester, scoring read from answer keys inside the database returning totals only, applier ≠ scorer, refused for non-objective papers, written through `submit_exam_marks`.
7. **Board export** — profiles with a column whitelist, build validates final lock, verified marks, eligibility, no open malpractice and lists every blocker; freeze by a different person with SHA-256; `submission_status` is `adapter_unavailable` — **no board submission is implemented or claimed**.
8. **Event consumers / outbox** — `consume_exam_events` (idempotent inbox, `FOR UPDATE SKIP LOCKED`, retries then dead-letter after 5), `run_exam_reeval_queue`, adapter request outbox with leased claims, backoff and dead state.
9. **Module 10 compatibility** — v1 contract unchanged; `exam_results_readiness` and the handoff hold are additive.
10. **Private artifacts** — adapters `documents.m25`, `campus.m28`, `module.m34` are stored `unavailable` until a contract version is set; requests are queued, never faked; `complete_exam_artifact_request` attaches a private key (never a URL) to admit card version, paper revision or board export.
11. **Gaps closed** — see §3.

## 2. Evidence (this environment, synthetic data only)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx eslint lib app tests` | clean |
| `tests/db/exams-m9-operations.test.ts` (PGlite, Slice 6 functional + RLS + service layer) | 54 passed |
| `tests/db/exams-m9-concurrency.pg.test.ts` (**real PostgreSQL 17.12**, 8 separate connections) | 14 passed |
| `tests/db/pg-smoke.test.ts` (all 51 migrations apply on real PostgreSQL 17) | passed |
| `tests/security/migrations-guard.test.ts` (252 tenant tables, forced RLS, tenant-leading index) | passed |
| Full `vitest run` with `M9_PG_URL` set | see §5 |

Concurrency scenarios executed on real parallel connections: 8 distinct registrations (unique roll numbers); 8 same-student registrations (one live registration); parallel allocation (no duplicate sittings); parallel seating-plan generation and publication (unique versions, one draft, one published, no duplicate seats); parallel invigilator assignment (one live duty); parallel attendance marking; parallel marks submission with one idempotency key; parallel re-evaluation requests against a limit of 1; 12 parallel question creations (unique codes); two approvers racing on one question version; parallel paper generation and publication; parallel adapter claims (disjoint, all 20 claimed once); parallel event consumers (each event once); parallel queue runners.

### Bugs found by the new tests and fixed in Slice 6
- `text[] || 'literal'` was parsed as an array literal and failed at run time in OMR flag handling (found only because the tests executed it; the smoke load had passed). Fixed with `::text`.
- Applying a marks penalty when no marks existed silently succeeded; it now refuses (P0422).
- The Slice 4 test "confirmed candidate drops a subject" asserted that a demoted candidate keeps a sitting. That was the documented gap; the assertion now expects removal.

## 3. Security and integrity gaps — status

| Gap | Status |
|---|---|
| Registration / roll-number concurrency | closed, tested on real PostgreSQL |
| Seating / invigilation concurrency | closed, tested on real PostgreSQL |
| Paper generation / publication concurrency | closed, tested on real PostgreSQL |
| Guardian authorization | closed: identity checked in the database; cross-family, cross-school, teacher and other-student attempts refused (tested) |
| Demoted-candidate sitting cleanup | closed: trigger removes sittings, or records `sitting_cleanup_blocked` when marks exist |
| Answer-key / paper confidentiality | answer keys in a separate table; OMR scoring and reads return totals only; payload guard rejects answer-bearing adapter payloads |
| Forced RLS / RBAC / tenant isolation | all 28 new tables forced RLS, no DML for app roles, other-school staff see nothing (tested); RPCs service_role only |
| Immutable evidence and audit | append-only triggers on attendance, incident, malpractice, rubric revision, re-evaluation, export row tables |
| Idempotency / safe retry | idempotency keys on marks, OMR, export, adapter requests, rubric evaluations; replay on registration, attendance, outcome |
| Missing consumers | `attendance.absent_marked`, `fee.payment.received`, `dpdp.erasure.notice` (acknowledged only; exam evidence is retained) |
| Modules 25, 28, 34 | versioned, fail-safe adapter rows; unavailable until a contract version is set |

## 4. Integration dependencies and limits (read before relying on this)

- **Supabase Auth, Storage and hosted Postgres are UNVERIFIED.** Tests run on PGlite and a local PostgreSQL 17.12. Compatibility with Supabase is not claimed.
- **No OMR image processing.** The input is already-extracted bubble data.
- **No board submission.** Exports are frozen and checksummed; transfer needs an external adapter that does not exist.
- **Modules 25 / 28 / 34 are adapters only.** The purpose of Module 34 was not available, so its adapter is generic (`module.m34`). Nothing is stored to a real document store.
- The Slice 6 functional suite runs on PGlite (single connection); only concurrency and migration loading run on real PostgreSQL.
- Routes and the service layer are type-checked and the service layer is tested; the HTTP route files were generated from one template and not exercised through an HTTP server.
- A re-evaluation or penalty after a final lock requires a principal to reopen the lock first (by design).
- Real-time proctoring is not implemented and not claimed.
- Pre-existing, unrelated failure on untouched `main` (`9756769`): `tests/desk-modules-services.test.ts` "complaints service > overdue …". Not modified.

## 5. Final regression result

`M9_PG_URL=… npx vitest run`: 89 files, 88 passed, 1 failed; 1795 tests, 1793 passed, 1 failed, 1 skipped. The one failure is the pre-existing complaints-desk test named in §4; it fails identically on untouched `main`.

## 6. How to re-run the real-PostgreSQL tests

```
M9_PG_URL=postgres://postgres@127.0.0.1:<port>/postgres npx vitest run tests/db/exams-m9-concurrency.pg.test.ts tests/db/pg-smoke.test.ts
```
Only localhost URLs are accepted. Each run creates and drops its own `m9_*` database.
