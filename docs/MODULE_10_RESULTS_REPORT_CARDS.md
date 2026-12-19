# DronaIQ Module 10 — Results & Report Cards (Integration Handover Report)

**Agent:** `DRONAIQ-AGENT-03` (Antigravity)  
**Scope:** Backend & Database Foundation only (zero frontend changes)  
**Current Milestone:** **Slice 1.1 Complete** — Legacy Reconciliation, Module 9 Contract Parity, Moderation Integrity, Optimistic Concurrency & Transactional Outbox Hardening  
**Status:** Ready for independent integration review — **NOT production-ready**  
**Production access / hosted Supabase / live server / pushes / merges / deployments:** **NONE**

---

## 1. Exact Base and Commit History

- **Base commit SHA:** `9756769b4a59b0cbf73ee299b75a0dbad488d97d`
- **Commit 1 (Initial Module 10 backend):** `07c8adcf67d5b87dc6b3e5be970743ac0651312b`
- **Commit 2 (Slice 1.1 hardening):** Recorded by HEAD commit on `feat/m10-results-report-cards-agent03` (verify via `git log -1 --format=%H`).
- **Inspected peer branches (read-only, untouched):**
  - Module 9 (`feat/m09-examinations-agent02`): `f7487866c873c39de4093fe3eb83d64c8d117da2` (migrations `20261219000048`–`000051`; `20261219000048_exams_marks_ledger_locks_moderation.sql` verified unchanged from `97d0c3f`).
  - Module 25 (`feat/m25-documents-certificates`, **FROZEN**): `c120d252d38a79441adc86d2c61c471172a02040` (migrations `20261219000047`, `20261219025002`).
  - Module 1 (`20261219000063`–`000066`): **Not present** in any local branch or remote-tracking ref (`origin/main` and `origin/wip/local-snapshot` end at `20261201000045`; `feat/cards-gate-alumni-desk-push-v2` ends at `20261209000046`).

---

## 2. Branch and Worktree Details

- **Branch:** `feat/m10-results-report-cards-agent03`
- **Worktree:** `C:\Users\Hello\Downloads\dronaiq-m10-agent03`
- **Local database runtime used:** `@electric-sql/pglite` `^0.6.1` (single-connection embedded PostgreSQL-compatible WASM runtime; **no** PostgreSQL server, Docker, Podman, Supabase CLI, or Redis available locally).

---

## 3. Slice 1.1 Findings & Fixes

### A. Single-Authority Reconciliation (Legacy `026` `report_cards` vs Module 10 `report_card_versions`)
- **Audit finding:** Legacy `public.report_cards` (`20261129000026`) is read by `app/api/v1/report-cards/**`, `lib/print/load.ts` (`type === "report-card"`), and `lib/demo/runSeed.ts`, and written mutably by `lib/modules/exams/service.ts` (`publishTermResults`). Legacy `exams/service.ts` `getReportCard` also returned `403 forbidden` when a parent/student probed another student's card ID (IDOR existence leak).
- **Resolution (zero destructive changes):**
  - Designated **`public.result_published_snapshots` + `public.report_card_versions`** as the single canonical official result & report-card authority.
  - Added read-through compatibility bridge [legacy-bridge.ts](file:///C:/Users/Hello/Downloads/dronaiq-m10-agent03/lib/modules/results/legacy-bridge.ts) and wired `app/api/v1/report-cards/route.ts` and `app/api/v1/report-cards/[id]/route.ts` to prefer canonical `report_card_versions` (`authority_source: "m10_canonical"`), falling back read-only to legacy `report_cards` (`authority_source: "legacy_026"`) only when no canonical record exists for `(exam_term_id, student_id)`.
  - Normalized unauthorized single-card lookups (`403 → 404`) so IDs cannot be probed.
  - **Open owner decision:** Legacy `POST /api/v1/exams/terms/[termId]/publish` (`exams/service.ts` `publishTermResults`) and `lib/print/load.ts` remain untouched to preserve existing Module 9/legacy tests. Owner approval is requested to formally deprecate `publishTermResults` and switch `lib/print/load.ts` to read canonical `report_card_versions` first.

### B. Real Module 9 Producer Contract Parity (`exam-results-handoff.v1`)
Inspected `feat/m09-examinations-agent02:supabase/migrations/20261219000048_exams_marks_ledger_locks_moderation.sql` directly (`request_exam_results_handoff` & `ack_exam_results_handoff`) and caught **two real compatibility bugs** in Commit 1:
1. **Missing `"moderated"` enum value:** Module 9's `exam_marks.verification_status` allows `('entered','verified','moderated','rejected')`. Commit 1's schema omitted `"moderated"`, which would have rejected moderated marks from Module 9. **Fixed** in `lib/modules/results/schemas.ts`.
2. **Postgres `jsonb::text` SHA-256 mismatch:** Module 9 computes `encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex')`. PostgreSQL's `jsonb::text` sorts keys by `(UTF-8 byte length, lexicographical)` with `": "` and `", "` separators. **Fixed** by adding `postgresJsonbText(...)` in `lib/modules/results/engine.ts` and verifying constant-time parity in `m9-handoff-adapter.ts`. **Verified byte-for-byte against PGlite `encode(sha256(convert_to($1::jsonb::text, 'utf8')), 'hex')`.**
   - *Remaining verification note:* Once M09 and M10 merge, run an end-to-end test with real `numeric(6,2)` values (e.g., `80.00` vs `80`) from `request_exam_results_handoff` to confirm exact Postgres numeric formatting parity.

### C. Moderation Integrity & Controlled Application (`20261219010002`)
- Added source-binding & lifecycle columns to `result_moderation_proposals`: `base_calculation_sha256`, `base_optimistic_version`, `original_value_json`, `applied_at`, `applied_optimistic_version`, `applied_by`.
- Added `'stale'` and `'applied'` statuses.
- Added DB-level CHECK `result_moderation_no_self_decision` (`decided_by is null or decided_by <> proposed_by`) and `result_moderation_applied_pair`.
- Added trigger `private.guard_result_moderation_proposal()` forbidding content/source-binding edits and deletion of decided proposals (`55000`); only `approved → applied` transition is permitted post-decision.
- Implemented `public.decide_result_moderation_proposal(...)` (locks proposal + batch `FOR UPDATE`, rejects self-decision `P0403`, auto-marks **`stale`** if batch `optimistic_version` or student `calculation_sha256` moved since proposal creation).
- Implemented `applyApprovedModerations(...)` in `engine.ts` (never mutates raw Module 9 marks or handoff payloads; clamps `grace_marks`/`scaling` to `[0, max]`, applies `withhold`, `remark_override`, `status_override`) and `public.mark_result_moderations_applied(...)`.
- Both `transition_result_batch_status(..., 'approved', ...)` and `publish_result_batch(...)` now block (`P0422`) when any `'pending'` OR unapplied `'approved'` moderation proposal exists.

### D. Optimistic Concurrency & Transactional Outbox (`20261219010002`)
- Added `public.transition_result_batch_status(...)` (`FOR UPDATE`, optional `p_expected_version` returning `P0409` on stale conflict, enforces state machine + maker-checker + moderation gates, writes `result_batch_history` + `result_approvals`, AND emits `result.calculated` / `result.submitted_for_moderation` / `result.approved` **inside the same PostgreSQL transaction**).
- Hardened `public.publish_result_batch(...)` with optional `p_expected_version` (`P0409` on stale conflict) plus pending/unapplied moderation gates (`P0422`).
- Removed all post-update JS `emitResultEvent(...)` calls from `lib/modules/results/service.ts` so **all 7 Module 10 domain events** are emitted strictly inside atomic database transactions.
- Updated `batches/[id]/calculate`, `submit`, `approve`, and `publish` routes to accept optional `expected_optimistic_version` via `batchTransitionSchema`.

### E. Student & Guardian Privacy
- Verified in PGlite (`tests/db/module10-results.test.ts`): principal & assigned section teacher see all versions; unassigned section teacher sees `0`; linked guardian & student see **only `status = 'published'`** for their own/child's record (never superseded v1, never another student's card, never unpublished drafts); unrelated parent & Tenant B see `0`; anon denied `42501` on all tables and RPCs.
- Legacy read bridge normalizes unauthorized `403 → 404`.

### F. Module 25 Document Integration
- Frozen Module 25 (`c120d25`) untouched; no competing document vault created.
- `report-card-document.v1` remains disabled (`HTTP 501`, `status: "pending_m25_contract"`).

---

## 4. Migration Inventory & Cross-Agent Reconciliation

| Source | Migrations | Added Tenant-Scoped Tables | Branch `scoped.length` |
| --- | --- | --- | --- |
| Base (`9756769`) | `20261128000001` – `20261209000046` | 190 | 190 |
| Module 25 (`c120d25`) | `20261219000047`, `20261219025002` | +14 | 204 |
| Module 9 (`f748786`) | `20261219000048`, `20261219000049`, `20261219000050`, `20261219000051` | +24 | 214 |
| Module 1 (`063`–`066`) | **Not present locally** | — | — |
| **Module 10 (this branch)** | **`20261219010001`**, **`20261219010002`** (zero new tables) | **+9** | **199** |
| **Projected merged M09 + M25 + M10** | Unique, non-colliding | `190 + 24 + 14 + 9` | **`237`** |

Note: Projected count `237` excludes Module 1 (`063`–`066`), which is absent from local branches and must be recalculated when Module 1 is integrated.

---

## 5. Verification Results Matrix

| Category | Status | Evidence |
| --- | --- | --- |
| TypeScript (`tsc --noEmit`) | **PASSED** | Exit `0`, zero errors. |
| ESLint (`eslint .`) | **PASSED** | Exit `0`, 0 errors, 0 warnings. |
| Module 10 unit suite (`tests/unit/module10-results.test.ts`) | **PASSED** | 21/21 passed (incl. M9 `moderated`, `postgresJsonbText`, `applyApprovedModerations`). |
| Module 10 DB/PGlite suite (`tests/db/module10-results.test.ts`) | **PASSED** | 6/6 passed (incl. PGlite `jsonb::text` SHA-256 parity, maker-checker `23514`/`P0403`, stale proposal detection, unapplied moderation gate `P0422`, optimistic lock `P0409`, immutability `55000`, transactional outbox, RLS scoping, anon RPC denial `42501`). |
| Security & migration guards (`api-v1-guard`, `migrations-guard`, `sprint1`) | **PASSED** | 28/28 + 222/222 + 25/25 passed. |
| Full Vitest suite (`vitest run`) | **PASSED (with 1 pre-existing unrelated failure)** | **82/83 files, 1,522/1,523 tests passed** in full re-run after all Slice 1.1 edits. |
| Unrelated pre-existing failure (`tests/desk-modules-services.test.ts > complaints service > overdue`) | **FAILED (pre-existing, untouched)** | `Expected: "overdue"`, `Received: "escalated_to_principal"` (date-sensitive test unrelated to Module 10). |
| Multi-connection PostgreSQL concurrency (`tests/db/module10-concurrency.pg.mjs`) | **SKIPPED / NOT EXECUTED** | `SKIP: DATABASE_URL not set` — no local PostgreSQL server, Docker, Podman, or WSL available. PGlite is single-connection and does **not** prove concurrent PG safety. |
| Live Module 9 `request_exam_results_handoff` → `ack_exam_results_handoff` E2E | **BLOCKED BY EXTERNAL DEPENDENCY** | Module 9 (`f748786`) is not merged into this base commit. |
| Live Module 25 `report-card-document.v1` PDF vault issuance | **BLOCKED BY EXTERNAL DEPENDENCY** | Contract not yet approved or added to frozen Module 25 (`c120d25`). |
| Live Supabase Auth / PostgREST / Storage verification | **NOT EXECUTED** | No hosted/local Supabase stack permitted or available in this environment. |

---

## 6. Exact Changed-File List by Commit

### Commit `07c8adcf67d5b87dc6b3e5be970743ac0651312b` — Initial Module 10 Backend
- **Modified:** `core/events/handlers.ts`, `lib/auth/rbac.ts`, `lib/plugins/registry.ts`, `tests/security/migrations-guard.test.ts`, `tests/unit/sprint1.test.ts`.
- **Created:** `supabase/migrations/20261219010001_m10_results_report_cards.sql`, `lib/modules/results/{schemas,engine,m9-handoff-adapter,m25-document-adapter,events,service}.ts`, 16 route files under `app/api/v1/results/**`, `tests/unit/module10-results.test.ts`, `tests/db/module10-results.test.ts`, `tests/db/module10-concurrency.pg.mjs`, `docs/MODULE_10_RESULTS_REPORT_CARDS.md`.

### Commit 2 (HEAD) — Slice 1.1 Hardening & Reconciliation
- **Created:**
  - `supabase/migrations/20261219010002_m10_slice11_hardening.sql`
  - `lib/modules/results/legacy-bridge.ts`
- **Modified:**
  - `lib/modules/results/schemas.ts`
  - `lib/modules/results/engine.ts`
  - `lib/modules/results/m9-handoff-adapter.ts`
  - `lib/modules/results/service.ts`
  - `app/api/v1/report-cards/route.ts`
  - `app/api/v1/report-cards/[id]/route.ts`
  - `app/api/v1/results/batches/[id]/calculate/route.ts`
  - `app/api/v1/results/batches/[id]/submit/route.ts`
  - `app/api/v1/results/batches/[id]/approve/route.ts`
  - `app/api/v1/results/batches/[id]/publish/route.ts`
  - `tests/unit/module10-results.test.ts`
  - `tests/db/module10-results.test.ts`
  - `docs/MODULE_10_RESULTS_REPORT_CARDS.md`

---

## 7. Remaining Known Limitations & Next Tasks

1. **Owner cutover decision:** Confirm deprecation of `POST /api/v1/exams/terms/[termId]/publish` (`exams/service.ts`) and switch `lib/print/load.ts` to read canonical `report_card_versions` first.
2. **Real PostgreSQL concurrency test:** Run `tests/db/module10-concurrency.pg.mjs` (and expand it to test simultaneous `transition_result_batch_status` + `decide_result_moderation_proposal`) in CI against PostgreSQL 16+.
3. **Combined M09 + M10 integration test:** Verify live `request_exam_results_handoff` → `ingestHandoff` (including `numeric(6,2)` formatting parity) → `ack_exam_results_handoff`, and reconcile `migrations-guard.test.ts` across all branches including Module 1 once available.
4. **Module 25 contract approval:** Approve and implement `report-card-document.v1` before enabling report-card vault issuance.
5. **Next backend slice (Phase 2/3):** Atomic single-RPC recalculation write (`result_student_records` upsert + `mark_result_moderations_applied` + `transition_result_batch_status` inside one SQL transaction) and explicit `updateRemarks` optimistic-version guard.
