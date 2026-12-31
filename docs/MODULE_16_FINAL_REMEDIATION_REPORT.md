# Module 16 — Final Remediation Report

Branch `fix/m16-final-remediation-claude`, base `0c910b2` (rejected by the final acceptance audit). Backend only. Synthetic data only. Local disposable PostgreSQL 17 only; no hosted Supabase, no deployment.

**Verdict: BACKEND COMPLETE for the scope below, with the external dependencies listed in section 6 EXTERNALLY UNVERIFIED.** PGlite and local PostgreSQL results are not claims about hosted Supabase.

## 1. Findings and resolutions

| # | Finding | Resolution | Evidence |
|---|---|---|---|
| F1 | `digital_storage_key` exposed by the catalogue API and by direct authenticated table reads | Migration 016003: `revoke select on library_books from authenticated`, then a column-level grant that leaves out `digital_storage_key` and `next_copy_seq`. `formatOpacBook` drops both and returns `has_digital_resource`. Digital access returns only a signed URL (120 s, `LIBRARY_STORAGE_BUCKET`) and never the key. `library_digital_access_v1` checks tenant, borrower type, licence active/dates and daily limit, and raises P0503 before anything is counted when the storage adapter is down. The API fails closed (503) when signing is unavailable. | PGlite licence tests; real-PG direct `select digital_storage_key`, `select next_copy_seq`, `select *`, and a filter on the key all return 42501 for parent, student, teacher and admin roles; fake-signer service tests (success, null, throw, no key, no bucket). |
| F2 | Parent RLS used the bare `student_guardians` link | New `private.library_guardian_rls` (security definer, empty search_path) calls Module 4's non-logging `private.guardian_has_access` with the adapter's configured category. It returns false when the adapter is down or Module 4 is absent. Policies rebuilt on loans, reservations, renewal requests, fine history, disputes and collections. | Real Module 4 migrations applied: direct authenticated SQL on all five tables returns rows for a verified link and none for pending, disputed or rejected links, for a stranger, with the adapter off, and after a custody restriction. A bare link sees nothing without Module 4. |
| F3 | Fee handoff: no lease, disputed fines handed out, completion bound only to student and amount | New statuses `claimed`; `correlation_ref` (unique, `LB…`), `claim_token`, 10-minute lease. Claim takes a per-tenant advisory lock, rechecks under row locks, skips fines with a pending dispute, and can re-claim only after the lease expires (the old token then stops working). Completion needs the claim token and a fee request whose `reference` equals the correlation reference, with matching student and amount, status `open`, unexpired, created after the claim and not linked elsewhere. Settlement requires `requested`; paid settles the fine, cancelled or expired releases it. Dispute-open, waive and dispute-accept cancel queued and claimed collections; the idempotency key is free again after a cancel. | PGlite: unrelated request, wrong amount, wrong student, paid, cancelled, wrong token, replay, re-link, expired lease. Real PG: 10 simultaneous claims over 4 items hand out each once; 10 simultaneous completions of one claim (mixed right/wrong requests) give one link and P0409 for every wrong one; claim vs dispute race over 6 rounds never leaves a disputed fine claimed or requested. |
| F4 | Concurrency tests passed with the original lock order | New `library-m16-lockorder.pg.test.ts`: issue-from-reservation vs cancel vs expiry on one reservation, 30 rounds, three connections. Requires zero 40P01 and consistent book, copy, reservation and loan state. A negative control re-creates the cancel function in a second database with the original order (reservation, pause, book). | Committed code: 0 deadlocks. Negative control: deadlocks occur, so the test fails when the order is restored. Both databases are dropped afterwards. |
| F5 | Migration versions collided with Module 9 (`…000048/049`) | Renamed to `20261219016001`, `…016002`, new `…016003`. `scripts/check-migration-versions.mjs` (cross-folder) and `tests/security/migration-versions.test.ts` (this folder). | No collision with any branch; see section 4. |
| F6 | RPC-written audit rows have no `ip_hash` | `dpdp_audit_logs` is append-only, so a row cannot be updated. The service and workflow layers write a companion audit row with the IP hash after every successful write (all 26 routes plus issue, return, waive, reservation and book update). A failed call writes nothing; a failed companion write is logged and does not undo the committed change. | Service tests: one row after a write, none after a read, none after a failure. |
| F7 | Reconcile inflated availability | Surplus legacy copies are `available` only up to the recorded availability, otherwise `missing`. | Updated legacy backfill test. |
| F8 | Accountant lacked `campus_life:manage`; admin_staff was refused by fee RPCs | Fee-handoff routes and no-dues now require `campus_life:record`; the RPCs still enforce the role. | Route diff; role tests in PGlite. |
| F9 | `library_search_v1` unused; search capped at 200 rows in memory | `searchBooks` calls `library_search_v1` (full text, ISBN, title, author; limit/offset). | tsc, service tests. |
| F10 | Legacy return with null rate uses policy rate; stricter actor check | **Accepted and disclosed.** The null-rate change and the stricter `returned_to`/`issued_by` role check (principal, super_admin, admin_staff) are intentional and now both listed here. | — |
| F11 | PostgreSQL text reached clients | 23505, 23503, 23514, 22P02, 22007, 22008 now return generic messages. Only P0404, P0409, P0503, 42501 and 22023 pass the library's own text. | Service test with a leaking message. |
| F12 | Self-raised dispute could block no-dues forever | New `superseded` status. Waiving a fine supersedes the waiver's own pending dispute (others' disputes become `accepted`). | PGlite dispute tests. |
| F13 | Service role can write counters directly | **Not changed (residual).** `createBook` and the legacy paths still use the service role; revoking would break existing callers. All application writes go through the RPCs. Recommend a follow-up that moves book creation behind an RPC and then revokes counter writes. | — |
| F14 | Receive path ignored GRN header and PO status | Rejected GRN, or a PO not in approved/partially_received/fully_received/closed, is refused (P0409). | PGlite and real-PG tests. Module 17 itself is EXTERNALLY UNVERIFIED (no branch). |
| F15 | Report inaccuracies | This report lists `library_append_only_guard`, `library_patch_int` and `library_patch_text_array` as non-security-definer helpers (empty search_path, no anon/authenticated execute) and notes the no-dues route exists. `library_guardian_rls` is the single function `authenticated` may execute, by design. | Privilege scan updated. |

## 2. Changed files

Migrations: `20261219016001_library_management_completion.sql` (renamed, reconcile fix), `20261219016002_library_workflows.sql` (renamed), `20261219016003_library_final_remediation.sql` (new).
Code: `lib/modules/library/{engine,errors,service,workflows,workflow-schemas}.ts`; 26 route files under `app/api/v1/library/` (IP hash, permissions, search); `.env.example`, `docs/DEPLOY_MILESWEB.md` (`LIBRARY_STORAGE_BUCKET`).
Tests and tooling: `tests/db/library-m16-{remediation,concurrency.pg,module4.pg,lockorder.pg}`, `tests/library-m16-service.test.ts`, `tests/security/migration-versions.test.ts`, `scripts/check-migration-versions.mjs`.

## 3. API changes

- `POST …/fines/collections/claim` returns `item.claim_token`, `item.correlation_ref`, `item.lease_expires_at`.
- `POST …/fines/collections/[id]/complete` body is `{ fee_request_id, claim_token }`.
- `POST …/books/[id]/digital/access` returns `{ book_id, license_id, url, expires_in }`; no storage key.
- Catalogue responses add `has_digital_resource` and no longer contain `digital_storage_key` or `next_copy_seq`.
- `GET …/books` accepts `limit` and `offset`.

## 4. Verification

| Check | Result |
|---|---|
| Migration replay on base + M16 (PGlite and PostgreSQL 17) | PASS |
| Replay with each of M4, M9, M10, M11, M12, M13, M14, M15, M24, M25 migrations added | PASS, no failure and no duplicate version (11 scenarios) |
| Replay with all modules together | PASS; the only duplicate version is `20261219000047` between Modules 24 and 25, which are not mine |
| Cross-branch version check (this branch against M2, M4, M9–M15, M24) | No collision involving M16. Fusion's `m16-copilot` branch still uses `…000048`/`049` and collides with Module 9. |
| Forced RLS on all new tables, no direct write grants | PASS |
| Guardian RLS with the real Module 4 contract | PASS (4 tests) |
| Storage-key exposure (API and direct SQL) | PASS |
| Fee-handoff concurrency (claims, completions, claim vs dispute) | PASS (real PostgreSQL, 10 connections) |
| Lock-order regression and negative control | PASS |
| `tsc --noEmit` | PASS |
| `eslint .` | PASS |
| Full suite (once, real PG and Module 4 enabled) | 1,603 passed, 3 failed. Two are baseline failures that also fail on `9756769` (`tests/desk-modules-services.test.ts` overdue SLA, `tests/db/financial-intelligence-3b.test.ts` refund prompt). The third was my new version test matching an older library migration; fixed and re-run green. |
| Signed URLs on hosted Supabase Storage | EXTERNALLY UNVERIFIED (tested with a fake signer) |
| Module 4 `library` guardian category | EXTERNALLY UNVERIFIED (the adapter defaults to `homework`) |

## 5. Not changed

Module 11 still owns ledgers; Module 17 still owns procurement; no integration is simulated. Existing library APIs, circulation, reservations, fines, audit history and the Module 25 no-dues contract are preserved.

## 6. Remaining external dependencies

1. Module 4: add a `library` category (or confirm `homework`).
2. Module 11: a worker that creates the fee request with `reference = correlation_ref` and reports paid, cancelled or expired through the settle route.
3. Module 17: real procurement branch, to confirm GRN/PO status values.
4. Module 25: consumer of the no-dues contract.
5. Hosted Supabase: private bucket, signed-URL behaviour, `LIBRARY_STORAGE_BUCKET`.
6. Module 18: delivery of library notifications.
7. Fusion's `m16-copilot` branch should not be merged alongside this one without renumbering.

---

# Module 16 completion (22 Dec 2026): screens, campus scope, M17, M18, M25

Branch `feat/m16-library-complete-claude`, built on `fix/m16-final-remediation-claude` (`3613386`) merged with `integration/m17-m28-campus-claude` (`ce2953d`, which carries M17, M25 `9d85efe`, M18 `cf26665` and the M28 campus rules). The existing backend was kept; nothing was rebuilt.

## What was added

**Database** (one migration, `20261219028910_library_campus_m17_m18_m25.sql`): campus on libraries, copies, loans and reservations with the M28 rule (school-wide sees all, scoped sees own campuses only, a suspended campus is read-only); loan/reservation/book read models; partial deliveries (several receipts per goods-receipt line, bounded by the accepted quantity, idempotent by key); M25 document links (`library_document_links`, only `m25:doc:<uuid>` is stored); `library_me_v1`; digital access now also obeys the campus rule (a gap found by the end-to-end test: a north-campus student could open a main-campus resource).

**Server**: `lib/modules/library/desk.ts` (campus gate, dashboard, members, fines, digital, reports, audit, acquisitions, documents, notifications) and routes under `app/api/v1/library/`. A suspended campus returns 409 `campus_suspended`.

**Screens** (principal portal `/portal/principal/library`, and `/portal/library` for students, parents and teachers): overview, catalogue (books, journals, digital; copies, barcodes, stock count), issue/return/renew, reservations, members and policy, fines and payments (waive, dispute, hand-off to fee collection), acquisitions (request, receive accepted copies, close), digital and licences, reports with CSV, audit and stock discrepancies. Every screen has loading, empty and error states, validation, search, filters, paging and a phone layout; none uses inline styles. The admin console was not touched (`app/admin/CLAUDE.md`).

**Integrations**: M17 (indent, PO, GRN to library stock; accepted copies only, rejected goods never become copies; composite keys kept); M18 (reservation-ready, reservation-expired, overdue, due-soon and licence notices go through the event pipeline; `notifications/run` triggers them); M25 (documents attached by reference; the viewer's permissions decide; no storage key reaches the browser); M28 (campus on every list, action and report); M3/M4/M27 through the existing guardian and identity contracts.

## Verification (this branch)

| Check | Result |
|---|---|
| Seven end-to-end workflows + isolation, PGlite (`tests/db/library-m16-campus-e2e.test.ts`) | PASS 35/35 |
| M16 remediation DB suite | PASS |
| M17 acquisition workflow (`module17-library-acquisition`) | PASS (test updated: a receipt now needs an idempotency key to replay; a repeat without one is refused) |
| Real PostgreSQL 17: concurrency, lock order, M17 x M28 campus concurrency | PASS 23/23 |
| Real M4 guardian contract (`library-m16-module4.pg`, read-only M4 branch migrations) | PASS 4/4 |
| Migration replay on PostgreSQL 17 (the real-PG suites apply every migration to an empty database) and `scripts/check-migration-versions.mjs` | PASS (80 versions, 0 problems) |
| Security/migration guard suite | PASS (324) |
| UI contract and render tests (`tests/library-ui.test.ts`: 50 route contracts, logic, every section) | PASS 74/74 |
| `tsc --noEmit` | PASS |
| ESLint on every changed folder | PASS (0 problems) |
| `next build` (needed two scratch edits for the worktree, reverted) | PASS; `/portal/library` and `/portal/principal/library` built |
| Full vitest | 2,611 passed, 6 failed, 4 skipped; all 6 fail the same way on the integration base and are unrelated (complaints SLA, nalanda seed, hero studio, site header x3) |
| Fee payment worker (M11), live storage signing, any hosted Supabase | EXTERNALLY UNVERIFIED (synthetic `fee_collect_requests`, fake signer) |
| Browser click-through of the screens | NOT RUN (render tests only; no browser session) |

## Limits

1. M11 must create the fee request with `reference = correlation_ref` and report paid/cancelled/expired; until then collection stays `requested`.
2. Guardian reads need Module 4's `authorize_guardian_access` (tested against the M4 branch, not merged here) and its `library` category.
3. Digital opening needs the private storage bucket and signer; without them it fails closed.
4. Scoped lists post-filter at most a few thousand rows.
5. Migrations are not applied to any hosted database.

