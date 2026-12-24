# DronaIQ Module 10 — Results & Report Cards (Final Backend Handover)

**Agent:** `DRONAIQ-AGENT-03` (Antigravity)  
**Scope:** Backend & Database Foundation (zero frontend changes)  
**Status:** **`BACKEND COMPLETE` (Frozen)** — ready for independent review and combined integration testing. **Production readiness is NOT claimed** while external PostgreSQL concurrency, live Supabase, Module 9 combined E2E, and Module 25 contract verification remain pending.  
**Production access / hosted Supabase / live server / PR / merge / deploy:** **NONE**

---

## 1. Commit History & Worktree

- **Branch:** `feat/m10-results-report-cards-agent03` (pushed to `origin` only; no PR, no merge, no deploy)
- **Worktree:** `C:\Users\Hello\Downloads\dronaiq-m10-agent03`
- **Base SHA:** `9756769b4a59b0cbf73ee299b75a0dbad488d97d`
- **Commit 1 (Initial backend):** `07c8adcf67d5b87dc6b3e5be970743ac0651312b`
- **Commit 2 (Slice 1.1 hardening):** `7b159f8ec9f8f648b9e78587bd9dcf1b85eca074`
- **Commit 3 (Final completion & freeze):** HEAD commit on `feat/m10-results-report-cards-agent03` (verify via `git rev-parse HEAD`).

---

## 2. Final Backend Completion Summary (All 10 Items)

1. **Single-transaction recalculation, moderation application & batch transition (`20261219010003`):**
   - `public.recalculate_result_batch(...)` locks `result_batches` `FOR UPDATE`, verifies `p_expected_version` (`P0409`), upserts `result_student_records`, marks validated handoffs `'processed'`, marks approved moderation proposals `'applied'`, bumps `optimistic_version`, transitions to `'in_review'`, writes `result_batch_history` + `result_approvals`, and emits `result.calculated` into `public.domain_events` — **all in one atomic transaction**. Verified via PGlite rollback test (2nd row FK failure leaves zero student rows and zero orphan outbox events).
2. **Optimistic-version protection on every mutable pre-publication operation:**
   - `recalculate_result_batch`, `update_result_remarks`, `create_result_moderation_proposal`, `decide_result_moderation_proposal`, `transition_result_batch_status`, `create_result_amendment_batch`, and `publish_result_batch` all lock `result_batches` `FOR UPDATE` and enforce `p_expected_version` (`P0409`).
   - `update_result_remarks` bumps `optimistic_version`, enforces teacher vs principal-remark RBAC (`P0403`), supports clearing remarks to `null`, rejects closed/published batches (`P0409`), and logs audit history.
   - `create_result_amendment_batch` runs idempotently under row lock.
3. **Canonical report-card integration (preserving legacy `026` history):**
   - `lib/print/load.ts` (`type === "report-card"`) now reads canonical `report_card_versions` **first** using immutable `academic_snapshot_json` and `report_card_json`, falling back read-only to legacy `public.report_cards` for historical records.
   - `app/api/v1/report-cards/route.ts` and `app/api/v1/report-cards/[id]/route.ts` use `lib/modules/results/legacy-bridge.ts` (`authority_source: "m10_canonical" | "legacy_026"`), normalizing unauthorized `403 → 404`.
   - Added controlled revocation RPC `public.revoke_report_card_version(...)` and endpoint `POST /api/v1/results/report-card-versions/[id]/revoke` (`results:publish`, irreversible — reversion blocked by trigger `55000`).
4. **Legacy publication-authority conflict — required central integration change:**
   - Module 9-owned `lib/modules/exams/service.ts` was **not modified**.
   - **Required integration-owner change during merge:**
     - Deprecate/retire `publishTermResults` (`POST /api/v1/exams/terms/[termId]/publish`) so new official publications go strictly through `POST /api/v1/results/batches/[id]/publish` (`public.publish_result_batch`).
     - Keep `public.report_cards` read-only for legacy `026` history and existing demo fixtures (`lib/demo/runSeed.ts`).
5. **Module 9 handoff compatibility (`feat/m09-examinations-agent02` @ `f7487866`):**
   - Verified `20261219000048_exams_marks_ledger_locks_moderation.sql` directly (`request_exam_results_handoff` & `ack_exam_results_handoff`).
   - Added `"moderated"` to `verification_status` schema and `postgresJsonbText(...)` matching Postgres `jsonb::text` key ordering/spacing.
   - **Honest parity note on `numeric(6,2)` trailing zeros:** Integer/standard JSON keys match PGlite `encode(sha256(convert_to(v::jsonb::text, 'utf8')), 'hex')` byte-for-byte. When Postgres emits scaled `numeric(6,2)` literals like `80.00` inside `jsonb::text`, standard JS `JSON.parse` drops trailing zeros (`80`). Therefore, during combined M09 + M10 integration, Module 9 should either normalize JSON numbers or pass canonical SHA-256 alongside `payload_sha256` (documented as an integration test item).
6. **Complete Module 10 workflows:** Versioned lockable policies, handoff ingestion & superseding lineage, deterministic calculation (never converting missing marks to `0`), moderation proposals with source binding + maker-checker + stale detection + controlled application, approvals/rejections with resubmission, atomic publication, immutable snapshots, amendments, revocation, and role-scoped student/guardian/section-teacher access.
7. **Security, RBAC, forced RLS & outbox:** All 9 tables enforce `ENABLE + FORCE ROW LEVEL SECURITY`, composite tenant FKs, zero `PUBLIC`/`anon` privileges, `SELECT`-only `authenticated`, and `SECURITY DEFINER` RPCs with `SET search_path = ''` granted strictly to `service_role`. All 7 domain events are emitted strictly inside atomic SQL transactions.
8. **Module 25 boundary:** Frozen `feat/m25-documents-certificates` (`c120d252`) untouched; `report-card-document.v1` stays fail-closed (`HTTP 501`, `status: "pending_m25_contract"`).
9. **Migration & security-guard reconciliation (actual local branches):**
   - Base (`9756769`): 190 tenant-scoped tables (`20261128000001`–`20261209000046`).
   - Module 25 (`c120d252`): `20261219000047`, `20261219025002` (+14 → `204`).
   - Module 9 (`f7487866`): `20261219000048`–`20261219000051` (+24 → `214`).
   - Module 1 (`063`–`066`): **Not present in any local branch/remote-tracking ref** (`origin/main` and `origin/wip/local-snapshot` end at `20261201000045`; `feat/cards-gate-alumni-desk-push-v2` ends at `20261209000046`).
   - **Module 10 (this branch):** `20261219010001`, `20261219010002`, `20261219010003` (+9 → **`199`**).
   - **Projected merged M09 + M25 + M10 `scoped.length`:** **`237`** (must be recalculated when Module 1 is integrated).

---

## 3. Final Verification Results

| Check | Status | Result |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | **PASSED** | Exit `0`, zero errors. |
| `npm run lint` (`eslint .`) | **PASSED** | Exit `0`, 0 errors, 0 warnings. |
| Module 10 unit suite (`tests/unit/module10-results.test.ts`) | **PASSED** | 21/21 passed. |
| Module 10 DB/PGlite suite (`tests/db/module10-results.test.ts`) | **PASSED** | 7/7 passed (incl. rollback test, optimistic remarks, amendment RPC, revoke RPC, M9 `jsonb::text` tests, RLS & immutability). |
| Security & migration guards (`api-v1-guard`, `migrations-guard`, `sprint1`) | **PASSED** | 28/28 + 222/222 + 25/25 passed. |
| Full Vitest suite (`vitest run`) | **PASSED (1 pre-existing unrelated failure)** | **82/83 files, 1,523/1,524 tests passed**. |
| Unrelated pre-existing failure (`tests/desk-modules-services.test.ts > complaints service > overdue`) | **FAILED (pre-existing, untouched)** | `Expected: "overdue"`, `Received: "escalated_to_principal"`. |
| Multi-connection PostgreSQL concurrency (`tests/db/module10-concurrency.pg.mjs`) | **SKIPPED / NOT EXECUTED** | `DATABASE_URL` not set (no local PG / Docker / Podman / WSL). Tests parallel `publish_result_batch`, `transition_result_batch_status`, and `decide_result_moderation_proposal`. |
| Live Module 9 E2E (`request_exam_results_handoff` → `ack_exam_results_handoff`) | **BLOCKED BY EXTERNAL DEPENDENCY** | Module 9 (`f7487866`) not merged into base; also check `numeric(6,2)` trailing-zero digest parity. |
| Live Module 25 `report-card-document.v1` PDF vault | **BLOCKED BY EXTERNAL DEPENDENCY** | Contract pending approval on frozen Module 25 (`c120d252`). |
| Live Supabase Auth / PostgREST / Storage | **NOT EXECUTED** | Prohibited / unavailable locally. |

---

## 4. Database Inventory (Module 10)

### Migrations (3 files, 9 tenant-scoped tables, 0 collisions)
- `supabase/migrations/20261219010001_m10_results_report_cards.sql` — 9 tables, immutability triggers, `publish_result_batch` RPC.
- `supabase/migrations/20261219010002_m10_slice11_hardening.sql` — moderation binding/guard trigger, `decide_result_moderation_proposal`, `mark_result_moderations_applied`, `transition_result_batch_status`, hardened `publish_result_batch`.
- `supabase/migrations/20261219010003_m10_atomic_recalc_and_remarks.sql` — `recalculate_result_batch`, `update_result_remarks`, `create_result_moderation_proposal`, `create_result_amendment_batch`, `revoke_report_card_version`.

### REST Endpoints (17 routes under `app/api/v1/results/**` + unified legacy bridge on `/api/v1/report-cards/**`)
- Policies: `GET/POST /api/v1/results/policies`, `POST /api/v1/results/policies/[id]/approve`
- Handoffs: `GET/POST /api/v1/results/handoffs`
- Batches: `GET/POST /api/v1/results/batches`, `POST .../calculate`, `submit`, `moderate`, `remarks`, `approve`, `reject`, `publish`, `amend`
- Moderations: `POST /api/v1/results/moderations/[id]/decide`
- Report-card versions: `GET /api/v1/results/report-card-versions`, `GET .../[id]`, `POST .../[id]/revoke`, `POST .../[id]/document-handoff` (`501`)
- Legacy read-through bridge: `GET /api/v1/report-cards`, `GET /api/v1/report-cards/[id]`

---

## 5. Changed-File List by Commit

- **Commit `07c8adcf67d5b87dc6b3e5be970743ac0651312b`:** Initial Module 10 backend (32 files: migration `010001`, `lib/modules/results/*`, 16 API routes, `rbac.ts`, `registry.ts`, `handlers.ts`, `migrations-guard.test.ts`, `sprint1.test.ts`, unit/DB/concurrency tests, initial doc).
- **Commit `7b159f8ec9f8f648b9e78587bd9dcf1b85eca074`:** Slice 1.1 hardening (15 files: migration `010002`, `legacy-bridge.ts`, `schemas.ts`, `engine.ts`, `m9-handoff-adapter.ts`, `service.ts`, legacy `report-cards` routes, 4 batch routes, unit/DB tests, doc).
- **Commit 3 (HEAD — Final Completion):**
  - Created: `supabase/migrations/20261219010003_m10_atomic_recalc_and_remarks.sql`, `app/api/v1/results/report-card-versions/[id]/revoke/route.ts`
  - Modified: `lib/modules/results/schemas.ts`, `lib/modules/results/service.ts`, `lib/print/load.ts`, `tests/db/module10-results.test.ts`, `tests/db/module10-concurrency.pg.mjs`, `docs/MODULE_10_RESULTS_REPORT_CARDS.md`

---

## 6. External Dependencies Before Production Release
1. Run `tests/db/module10-concurrency.pg.mjs` against a real disposable PostgreSQL 16+ instance in CI.
2. Merge and E2E-test Module 9 (`f7487866`) + Module 10 (`request_exam_results_handoff` → `ingestHandoff` incl. `numeric(6,2)` digest handling → `ack_exam_results_handoff`).
3. Integration-owner deprecation of `exams/service.ts` `publishTermResults`.
4. Approval & implementation of `report-card-document.v1` in Module 25 (`c120d252`).
5. Reconcile `migrations-guard.test.ts` once Module 1 (`063`–`066`) is available.
6. Live Supabase Auth / PostgREST / Storage staging verification.
