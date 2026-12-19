# Module 16 (Library) — Remediation Report

Branch `fix/m16-library-remediation-claude`, base `9756769`. Implementation by Claude Code (independent of the author of the audited migration).
Input audited: Fusion's uncommitted `20261219000048_library_management_completion.sql`, SHA-256 `8e3b4f830549b811fbdba8422447d546080eefe671fa37acd3aeeca44bd68c6e`.
Fusion's worktree (`dronaiq-m16-copilot`) was not modified (re-checked at the end: same hash, same single untracked file). Module 4 and every other agent's worktree were only read, never written.

## Verdict

**BACKEND COMPLETE for the scope below, with the external dependencies listed in section 6.** Every audit finding is resolved or, where it depends on another module, closed with a fail-closed adapter. Nothing that depends on Module 4, 11, 17, 18, 25 or file storage is claimed as integrated beyond what was executed here. Nothing was deployed, merged or opened as a PR.

Behaviour changes callers must know about (section 7): parents get **no** library self-service or loan visibility until a principal enables the Module 4 adapter; `available_copies` can no longer be edited directly.

## 1. Findings and resolutions

| Audit finding | Resolution | Proof (test) |
|---|---|---|
| **C1** four composite FKs had no parent `(tenant_id, id)` key, migration did not apply | Unique keys added: on the new `library_acquisition_requests` and `library_acquisition_items`, and, additively, on `purchase_indent_lines` and `goods_receipt_lines` (Module 17 tables). Migration set applies cleanly on PGlite and on real PostgreSQL 17.12. | `C1 migration + schema` (PGlite); every real-PG suite builds the full set |
| **H1** guardian = any `student_guardians` row | `private.library_guardian_ok` requires an active parent membership, a guardian record bound to that user and linked to the child, the `guardian_access` adapter set `available` by a principal, `public.authorize_guardian_access` to exist, and it to return `allowed`. Missing function, adapter off, exception, or `allowed:false` all deny. `library_assert_borrower` and `library_my_borrowers_v1` use it; the service no longer reads `student_guardians` itself. | `H1 guardian authorization fails closed` (6 tests); `library-m16-module4.pg.test.ts` against the **real** Module 4 migrations: pending/disputed link denied, verified allowed, an activated custody restriction denies again |
| **H2** accession collision after shrink/grow | `library_books.next_copy_seq` counter, `private.library_next_accession` skips any number already used in the school (including retired copies); `library_book_update_v1` only retires *available* copies and refuses to remove issued/reserved ones. `library_recount` derives counts from copies. | `shrinks 5->3 then grows back`, `skips an accession number another book already owns`, `accession allocation under parallel growth never collides` (real PG) |
| **H3** deadlock-prone lock order | One documented order in every function: book → borrower advisory lock → reservation → copy → loan → dispute/collection/acquisition rows. Functions that start from a loan/reservation id read it unlocked, lock the book, then lock and re-check the row. Expiry locks per row with `skip locked`. | `no deadlock under mixed issue/cancel/return/expire/renew storms` (6 rounds × 10 parallel ops per run, repeated runs, no `40P01`/`40001`) |
| **H4** workflows with tables but no functions/API/tests | Implemented as transactional functions + service + routes + tests: fine waive (writes fine history), disputes (open/resolve, resolver ≠ disputer), Module 11 collection hand-off (request/claim/complete/settle), digital licences (save/activate/access with daily limit), acquisition (request/receive against Module 17 GRN lines), no-dues contract, stocktake, copy add/status, policy, adapters, outbox dispatch, loan purge. | `fines, disputes and Module 11 collection`, `digital licences`, `acquisition receipts`, `Module 25 no-dues contract` |
| **M1** backfill dropped copies / overwrote counts silently | `private.library_reconcile_stock` (also `library_reconcile_stock_v1`, principal only). Creates copies from loan accessions, records `accession_conflict` instead of dropping, tops up to the recorded total with `LEGACY-` copies, links `copy_id`, recounts, and records `count_changed` with before/after. Conflict ownership is deterministic (open loan wins, then latest loan, then lowest book id). Idempotent; run at migration time and on demand. | `M1 safe, idempotent backfill with discrepancy reporting` (legacy data loaded *before* the migration; re-run changes nothing) |
| **M2** legacy RPCs ignored `p_max_active_loans` / fine params | `issue_library_book` and `return_library_book` keep their exact signatures and now delegate to the v1 functions with the caller's limit / rate / grace / cap honoured (a null cap = no cap, as before). | `legacy issue_library_book honours p_max_active_loans`, `legacy return_library_book honours its fine parameters` |
| **M3** `42501`, `P0503`, `22P02` became 500 | `lib/modules/library/errors.ts` maps P0404/P0409/23505/42501/P0503/22023/22P02/23503/23514/40P01/40001; unknown codes stay 500 and never leak the database message. Used by the service and all new routes. | `mapLibraryRpcError` table test, `returnLoan maps…` |
| **M4** notification failure blocked lending | `library_emit_v1` never raises: failure parks the event in `library_event_outbox` (unique per idempotency key); `library_outbox_dispatch_v1` retries. | `M4 events never block lending (outbox)` |
| **M5** append-only guard blocked all deletes | History/fine/renewal rows can never be updated; delete is allowed only when the parent loan is already gone. Service role has no `DELETE` on loans. `library_loan_purge_v1` (principal only, reason required, closed + settled + past `history_retention_years`, audited) is the single way a loan is removed. | `M5 history is append-only and purge is controlled`, `service_role cannot delete loans directly` |
| **M6** return dates unvalidated; no replacement charge | Return date must be between the issue date and today. Lost books are charged `replacement_cost_paise` (or an office-assessed amount); damaged books only when the office assesses one; recorded as `fine.replacement` in fine history. | `validates return dates`, `replacement charge…` |
| Low: copies/licences readable by all members | Copies, licences, history, stocktakes, discrepancies, acquisitions are office-readable only (`super_admin, principal, admin_staff, accountant`); fine/renewal/dispute/collection rows are readable by the borrower or a guardian. | `RLS read paths for app roles` |
| Low: `actor_role` never populated | History trigger records the actor's membership role. | `history rows … record the actor role` |
| Low: non-numeric patch values raised `22P02` | `private.library_patch_int/_text_array` return `22023`. | `returns 22023 (not 22P02)` |
| Low: no campus column | The schema has no `campus_id` anywhere; isolation is by tenant, as everywhere in this codebase. Documented, not invented. | cross-tenant tests |
| Low: not re-runnable | Matches repo convention (migrations are applied once). The backfill block itself is idempotent. | — |

## 2. Changed files

Migrations (new, nothing released was edited):
- `supabase/migrations/20261219000048_library_management_completion.sql` — schema, RLS, helpers, circulation core, backfill (replaces the audited Fusion file of the same version; the original is preserved by hash above).
- `supabase/migrations/20261219000049_library_workflows.sql` — fines, disputes, collection, digital licences, acquisition, no-dues.

Application code:
- `lib/modules/library/service.ts` (existing API preserved, now RPC-backed), `schemas.ts` (optional `idempotency_key`, `reservation_id`, optional fine params, `replacement_charge_paise`, `replacement_cost_paise`).
- New: `lib/modules/library/errors.ts`, `workflows.ts`, `workflow-schemas.ts`.
- 26 new route files under `app/api/v1/library/` (policy, copies, copy status, stocktake, stock reconcile/discrepancies, renew, purge, dispute, collection, fine disputes/collections, reservation expiry, digital licences/access/active, acquisitions + receive, student no-dues, adapters, outbox dispatch). Permissions: read = self-service, manage = office, approve = principal-only; the database function re-checks the role.

Tests: `tests/db/library-m16-remediation.test.ts`, `library-m16-concurrency.pg.test.ts`, `library-m16-module4.pg.test.ts`, `lib-fixture.ts`, `pgReal.ts`, `pg.d.ts`; `tests/library-m16-service.test.ts`; `tests/security/migrations-guard.test.ts` (16 new tables, count 190 → 206); `tests/db/harness.ts` (exports `BOOTSTRAP`).

## 3. Tests actually executed

| Run | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx eslint .` | exit 0 |
| `tests/db/library-m16-remediation.test.ts` (PGlite) | 48 / 48 passed |
| `tests/library-m16-service.test.ts` | 25 / 25 passed |
| `tests/db/library-m16-concurrency.pg.test.ts` (PostgreSQL 17.12, 10 separate connections) | 11 / 11 passed; re-run 10+ times after the fixes, alone and inside the full suite, with no failure |
| `tests/db/library-m16-module4.pg.test.ts` (real Module 4 migrations 070-073 from the m04 branch, read-only) | 2 / 2 passed |
| `tests/security` (migration guard, API guard) | 257 / 257 passed |
| Full suite `npx vitest run` with `LIB_PG_URL` and `M04_MIGRATIONS_DIR` set | 1,587 passed, **2 failed**, 85 files |

The 2 failures are pre-existing and unrelated to the library (neither file imports library code; both also failed in the Module 4 worktree run before this work): `tests/db/financial-intelligence-3b.test.ts` ("flags a large refund as a review prompt…", fixture date `2026-12-19` with `since_days: 1`) and `tests/desk-modules-services.test.ts` ("overdue: lists open tickets past their SLA…"). I did not modify them. I could not re-run them on a clean baseline checkout (the main checkout has no installed dependencies), so "pre-existing" rests on the earlier Module 4 run plus the absence of any library import.

Concurrency scenarios proven on real PostgreSQL: 8 connections racing one copy (exactly 1 wins); 10 connections replaying one idempotency key (1 loan); parallel reservations + one return (exactly one promoted); duplicate live reservation (1 row); mixed storms (no deadlock, counts equal copy rows, no copy both held and available); renew vs return; digital daily limit (10 parallel, limit 3 → exactly 3); acquisition receipts never exceed the requested quantity and one goods-receipt line is received once; parallel growth never collides on accession numbers; dispute/resolve/collection races produce one active row and one waiver; per-borrower loan limit holds across connections.

The concurrency run found two real defects in my own work during development and both were fixed: backfill accession ownership depended on iteration order (now deterministic), and (test fixture) idempotency keys collided across connections in the same millisecond.

## 4. Security verification

- Forced RLS on all 16 new tables (asserted from the catalog and by the static migration guard); `anon` has no grant on any library table; `authenticated` has `SELECT` only.
- All `library_*` functions (public and private, 40+) are `SECURITY DEFINER` with `search_path = ''` and not executable by `anon`, `authenticated` or `public`; the legacy two RPCs likewise. Public RPCs are callable by `service_role` only; the route layer supplies the verified actor.
- Tenant isolation: tenant B actors get `P0404`/`42501` on tenant A books, loans, acquisitions and students; RLS returns none of tenant A's rows.
- Maker-checker: a dispute cannot be resolved by whoever raised it; waiver, purge, reconcile, adapters and policy are principal-only.
- Idempotency: issue, renew, reservation create, collection request, acquisition receive (per goods-receipt line).

## 5. Compatibility with existing library APIs and consumers

- `issue_library_book(...)` and `return_library_book(...)` keep their signatures and return shapes; the HTTP routes keep their paths, methods, permissions and response fields. Issue refusals keep error code `loan_not_eligible`; closed-loan returns keep `invalid_transition`; a stranger's reservation cancel still looks like `not_found`.
- Consumers: `lib/modules/ops-intelligence`, `lib/demo/runSeed.ts`, `tests/demo/nalanda-seed.test.ts`, `tests/ops-intelligence`, the AI orchestrator's use of `createLibraryService` — all pass in the full run; `library_loans` columns they read are unchanged. Books inserted directly get copies from a trigger; loans inserted directly (as the demo seed does) have no `copy_id` and are linked by `library_reconcile_stock_v1` or matched by accession on return.
- Module 25: the library publishes `library_no_dues_v1` → `{contract: "library-no-dues.v1", library_cleared, open_loans, pending_fines, pending_fine_paise, active_collections, open_disputes}`. Module 25's certificate schema still takes a plain `library_cleared` boolean; **no Module 25 code was changed or verified** — the contract is ready to be consumed.

## 6. Remaining limitations and external dependencies

1. **Module 4 category.** Module 4 has no `library` category; the adapter's configured category (default `homework`) is used. Module 4 should add `library` and the adapter config should switch to it.
2. **Module 11 fee worker not built here.** The library queues a fine, exposes `claim`, validates the fee request the worker reports (same tenant, student, amount) and settles when it is `paid`. There is no worker/trigger on the fee side, and `library_fine_collection_settle_v1` must be called when Module 11 records payment. Staff fines are not collectable through student fees. `claim`/`complete` accept `super_admin`, `principal`, `accountant` roles; `admin_staff` can queue but not claim.
3. **Storage.** Digital access returns the storage key and reports `storage_adapter`; no signed URL is created. Supabase/B2 Storage remains UNVERIFIED. Daily limits use the UTC day.
4. **Notifications.** Events go through the existing `emit_domain_event` or the outbox. No real message was sent; Module 18 delivery is not verified.
5. **No `campus_id`** in the schema: isolation is by tenant.
6. **Audit IP hash.** Library audit rows written inside the database functions do not carry `ip_hash` (the old service-level audit did). Fixing it needs the IP passed as a function argument.
7. **Procurement keys.** Two unique constraints were added to Module 17 tables. If the Module 17 branch adds the same constraints under the same names, merge order matters.
8. **Legacy callers** of `issue_library_book` get a fresh idempotency key per call (they never had one).
9. **Deadlock freedom** is shown empirically (many parallel rounds, no `40P01`) and by the documented lock order; I did not run a negative control against the audited lock order, and this is not a formal proof.
10. **PGlite and a local PostgreSQL 17.12 server were used. Hosted Supabase was not tested**, so Supabase compatibility is not claimed.
11. The baseline row-level read policies for parents (`private.is_guardian_of`) are unchanged here; Module 4's migration 070 replaces that function with a verified version, so they inherit it when Module 4 is merged. On the bare baseline they still use the original unverified family link.

## 7. Behaviour changes to announce

- Parents and guardians see nothing in the library API (loans, reservations) and cannot reserve, renew or dispute until a principal sets the `guardian_access` adapter to `available` **and** Module 4 is deployed. This is deliberate fail-closed behaviour.
- `PATCH /library/books/:id` with `available_copies` is rejected (422). `total_copies` now adds or retires physical copies.
- `POST /library/loans/:id/return`: omitted fine settings use the school's borrowing policy (default 500 paise/day, 0 grace — the previous defaults).
- `waive-fine` now requires the fine to have no open fee request and records fine history; disputes pending on the loan are closed as accepted.

## 8. How to re-run

```
# PGlite + service + guards (no server needed)
npx vitest run tests/db/library-m16-remediation.test.ts tests/library-m16-service.test.ts tests/security

# real PostgreSQL concurrency (disposable LOCAL server only; the test creates and drops its own database)
LIB_PG_URL=postgres://user@127.0.0.1:54329/postgres npx vitest run tests/db/library-m16-concurrency.pg.test.ts

# cross-module check against the real Module 4 contract
LIB_PG_URL=... M04_MIGRATIONS_DIR=<path to Module 4's supabase/migrations> npx vitest run tests/db/library-m16-module4.pg.test.ts
```
