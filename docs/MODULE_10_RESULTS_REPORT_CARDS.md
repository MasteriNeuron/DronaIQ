# DronaIQ Module 10 — Results & Report Cards (Integration Handover Report)

**Agent:** `DRONAIQ-AGENT-03` (Antigravity)  
**Scope:** Backend & Database Foundation only (zero frontend changes)  
**Status:** Ready for independent integration review — **NOT production-ready**  
**Production access / hosted Supabase / live server / pushes / merges / deployments:** **NONE**

---

## 1. Exact Base and Final Commit SHAs

- **Base commit SHA:** `9756769b4a59b0cbf73ee299b75a0dbad488d97d`
- **Final commit SHA:** Recorded by the single local commit containing this handover file (verify via `git log -1 --format=%H` on `feat/m10-results-report-cards-agent03`).
- **Inspected peer branches (read-only, untouched):**
  - Module 9 (`feat/m09-examinations-agent02`): `f7487866c873c39de4093fe3eb83d64c8d117da2` (advanced from `97d0c3f` with migration `20261219000051_exams_registration_eligibility_admit_cards.sql`; `20261219000048_exams_marks_ledger_locks_moderation.sql` was unchanged between `97d0c3f` and `f748786`).
  - Module 25 (`feat/m25-documents-certificates`, **FROZEN**): `c120d252d38a79441adc86d2c61c471172a02040`.

---

## 2. Branch and Worktree Details

- **Branch:** `feat/m10-results-report-cards-agent03`
- **Worktree:** `C:\Users\Hello\Downloads\dronaiq-m10-agent03`
- **Primary repo worktree (`C:\Users\Hello\Downloads\dronaiq`):** Untouched (`9756769`).
- **Module 25 frozen worktree (`C:\Users\Hello\Downloads\dronaiq-m25-agent03`):** Untouched (`c120d25`).
- **Local database runtime used:** `@electric-sql/pglite` `^0.6.1` (embedded PostgreSQL-compatible WASM runtime; **no** local PostgreSQL server, Docker, Podman, Supabase CLI, or Redis available in this environment).

---

## 3. Initial Audit and Existing Implementation Rating

Prior to this assignment, Module 10 existed only as part of migration `20261129000026_exams_report_cards_and_promotion.sql` (`grading_scales`, `exam_terms`, `exam_schedules`, `exam_marks`, `report_cards`) and `lib/modules/exams/*`.

**Initial Rating:** **Partially Complete / Unsafe for Official Institutional Results**

Key defects found during audit (preserved untouched for backward compatibility, superseded cleanly by the additive Module 10 backend):
- `computeStudentTermResult` silently converted `null` marks to `0` instead of marking the result `incomplete`.
- `medical_exempt` subjects were counted as `0` in totals.
- Hardcoded `CBSE_8_POINT_SCALE` and `<= 2` compartment limit instead of configurable, versioned policies.
- `validateGradingScale` rejected decimal band boundaries.
- `verifyReportCardHash` used `===` instead of `crypto.timingSafeEqual`.
- Publication overwrote existing `report_cards` rows via `upsert(..., ignoreDuplicates: false)`.
- No versioned grading policies, no `exam-results-handoff.v1` consumer, no moderation proposals/maker-checker workflow, no immutable snapshots, no amendment lineage, no outbox events, and no Module 25 integration contract.

---

## 4. Features Matrix (Implemented / Partially Implemented / Missing)

| Capability | Status | Notes |
| --- | --- | --- |
| Versioned & lockable result policies | **Implemented** | Decimal bands, component weights sum check, rounding (`half_up`, `half_even`, `floor`, `ceil`), precision 0–2, explicit pass/subject-min/compartment/attendance rules, trigger-enforced lock immutability (`55000`). |
| Module 9 `exam-results-handoff.v1` consumer | **Implemented (local verified)** | Strict Zod contract, `lock.level === 'final'`, verified-only marks (`entered`/`rejected` rejected), tenant match, canonical/raw SHA-256 constant-time check, idempotency key, `source_version` superseding lineage, canonical `exam_schedules` mapping check. Live upstream RPC `ack_exam_results_handoff` awaits combined branch integration. |
| Deterministic calculation engine | **Implemented** | Reproducible SHA-256 hash (`canonicalizeJson`), never converts missing marks to `0` (`incomplete`), handles `absent`, `medical_exempt` (excluded/included by policy), `withheld`, `graded_only`, component weighting, attendance eligibility. |
| Moderation proposals & maker-checker approvals | **Implemented** | Proposals (`grace_marks`, `scaling`, `remark_override`, `status_override`, `withhold`), self-approval blocked for proposals and batch approvals (when `requires_maker_checker = true`), pending-moderation gate before approval, rejection with reason, remarks RBAC. |
| Atomic publication & amendment lineage | **Implemented** | `SECURITY DEFINER` RPC `public.publish_result_batch(...)` locks batch + policy (`FOR UPDATE`), permanently locks policy version, creates immutable `result_published_snapshots` + `report_card_versions`, supersedes prior published card, emits `result.published`/`result.amended` + `report_card.generated`/`report_card.reissued` inside the same transaction, replays idempotently. |
| Immutable historical snapshots & versioned report cards | **Implemented** | DB triggers forbid `UPDATE`/`DELETE` on `result_published_snapshots`, `result_approvals`, `result_batch_history`, and forbid content edits / deletions / status reversion on `report_card_versions`. |
| Student / guardian / section-teacher access scoping | **Implemented** | Enforced in both SQL RLS policies and `createResultsService` (`listReportCardVersions`, `getReportCardVersion`). Parents/students see only `status = 'published'`. |
| Module 25 document vault integration | **Deferred / Disabled** | Contract `report-card-document.v1` documented; endpoint returns `501` with `status: "pending_m25_contract"`. Frozen Module 25 untouched. |
| Event contracts & outbox handlers | **Implemented** | All 7 versioned events registered in `core.results` and `core/events/handlers.ts`. |
| Automated moderation application into recalculated marks | **Partially Implemented** | Proposals are persisted, reviewed, approved/rejected, and audited with maker-checker enforcement; applying approved `grace_marks`/`scaling` deltas automatically during recalculation is left for the next slice pending policy rules. |
| Multi-connection PostgreSQL concurrency verification | **Prepared / Blocked locally** | `tests/db/module10-concurrency.pg.mjs` created and safely refuses non-local hosts; **not executed** locally because no PostgreSQL server is installed. |
| Live Supabase Auth / Storage / PostgREST verification | **Missing (environment)** | Tested on PGlite only. |

---

## 5. Database Tables and Migration Inventory

### Migration Inventory Across Local Branches (Verified Unique)

- **Base (`9756769`):** `20261128000001` – `20261209000046` (190 tenant-scoped tables in `migrations-guard.test.ts`).
- **Module 25 (`feat/m25-documents-certificates` @ `c120d25`):** `20261219000047`, `20261219025002` (14 added tables; branch `scoped.length = 204`).
- **Module 9 (`feat/m09-examinations-agent02` @ `f748786`):** `20261219000048`, `20261219000049`, `20261219000050`, `20261219000051` (24 added tables; branch `scoped.length = 214`).
- **Module 1 (`20261219000063`–`000065`):** Not present in any local branch inspected.
- **Module 10 (this branch):** **`20261219010001_m10_results_report_cards.sql`** (dedicated `010xxx` namespace — zero collision; 9 added tables; branch `scoped.length = 199`).
- **Expected combined `migrations-guard.test.ts` `scoped.length` after merging M09 + M25 + M10:** `190 + 24 + 14 + 9 = 237`.

### Tables Created by `20261219010001_m10_results_report_cards.sql`

1. `public.result_policy_versions` — versioned grading/result policies with permanent lock trigger (`private.guard_locked_result_policy_version`).
2. `public.result_handoff_ingestions` — `exam-results-handoff.v1` ledger with unique `(tenant_id, idempotency_key)` and `(tenant_id, exam_schedule_id, source_version)` + superseding FK.
3. `public.result_batches` — batch state machine (`draft`, `processing`, `in_review`, `moderation_requested`, `approved`, `published`, `superseded`, `rejected`, `cancelled`), `optimistic_version`, `amendment_of_batch_id`.
4. `public.result_student_records` — computed per-student results with input/policy/attendance snapshots and `calculation_sha256`.
5. `public.result_moderation_proposals` — scoped moderation proposals and decisions.
6. `public.result_approvals` — append-only approval decision ledger (immutable trigger).
7. `public.result_batch_history` — append-only status transition audit log (immutable trigger).
8. `public.result_published_snapshots` — strictly immutable published snapshots with version lineage (`supersedes_snapshot_id`).
9. `public.report_card_versions` — immutable-content report cards bound to exact snapshot version, unique `verification_code`, `status` (`published`/`superseded`/`revoked`, reversion blocked by trigger), `document_handoff_status`.

### RPC Created
- `public.publish_result_batch(p_tenant_id uuid, p_batch_id uuid, p_actor_user_id uuid, p_actor_role text, p_school_snap jsonb, p_academic_snap jsonb, p_cards jsonb) returns jsonb` — `SECURITY DEFINER`, `SET search_path = ''`, `EXECUTE` revoked from `public`, `anon`, `authenticated`, granted to `service_role` only.

Existing `026` tables (`grading_scales`, `exam_terms`, `exam_schedules`, `exam_marks`, `report_cards`) and existing `app/api/v1/report-cards/**` routes are preserved untouched.

---

## 6. API Endpoints and Permissions

All 16 endpoints live under `app/api/v1/results/**`, wrap every handler in `tenantRoute(..., "core.results", ...)`, and never accept `tenant_id` from request bodies or query strings.

| Method & Path | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/results/policies` | `results:configure \| process \| submit \| moderate \| approve` | List policy versions (`policy_code` filter) |
| `POST /api/v1/results/policies` | `results:configure` (principal/super_admin only) | Create draft policy version (validates bands & weights) |
| `POST /api/v1/results/policies/[id]/approve` | `results:approve` (principal/super_admin only) | Approve policy version |
| `GET /api/v1/results/handoffs` | `results:process` | List ingested Module 9 handoffs |
| `POST /api/v1/results/handoffs` | `results:process` | Validate & ingest `exam-results-handoff.v1` payload |
| `GET /api/v1/results/batches` | `results:process \| submit \| moderate \| approve \| publish` | List result batches |
| `POST /api/v1/results/batches` | `results:process` | Create idempotent result batch |
| `POST /api/v1/results/batches/[id]/calculate` | `results:process` | Calculate deterministic student results from handoffs or canonical marks |
| `POST /api/v1/results/batches/[id]/submit` | `results:submit` | Submit batch for moderation/approval |
| `POST /api/v1/results/batches/[id]/moderate` | `results:moderate` | Create moderation proposal |
| `POST /api/v1/results/moderations/[id]/decide` | `results:approve` | Approve/reject moderation proposal (maker-checker enforced) |
| `POST /api/v1/results/batches/[id]/remarks` | `results:submit \| moderate \| approve` | Update teacher remarks (principal remarks require approver role) |
| `POST /api/v1/results/batches/[id]/approve` | `results:approve` | Approve batch (maker-checker + zero pending proposals) |
| `POST /api/v1/results/batches/[id]/reject` | `results:approve` | Reject batch with reason |
| `POST /api/v1/results/batches/[id]/publish` | `results:publish` (principal/super_admin only) | Atomic transactional publication via `publish_result_batch` |
| `POST /api/v1/results/batches/[id]/amend` | `results:approve` | Create amendment batch referencing a published batch |
| `GET /api/v1/results/report-card-versions` | `report_cards:read` | Role-scoped list (admin, section teacher, guardian, student) |
| `GET /api/v1/results/report-card-versions/[id]` | `report_cards:read` | Role-scoped single report-card version |
| `POST /api/v1/results/report-card-versions/[id]/document-handoff` | `results:publish` | Marks `pending_m25_contract` and returns HTTP `501` |

---

## 7. Module 9 Ingestion Contract Details (`exam-results-handoff.v1`)

Read-only inspection of `feat/m09-examinations-agent02:supabase/migrations/20261219000048_exams_marks_ledger_locks_moderation.sql`:
- **Producer table:** `public.exam_results_handoffs`
- **Producer RPC:** `public.request_exam_results_handoff(p_tenant_id, p_schedule_id, p_actor_user_id)`
- **Acknowledgement RPC:** `public.ack_exam_results_handoff(p_tenant_id, p_handoff_id, p_outcome, p_error default null)` with `p_outcome in ('delivered', 'acknowledged', 'failed')`.
- **Digest:** SHA-256 hex of payload (`encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex')`). Consumer verifies constant-time (`timingSafeEqual`) against canonicalized JSON or `JSON.stringify` output.
- **Validation enforced by Module 10:** `contract === "exam-results-handoff.v1"`, `payload.tenant_id === session.tenantId`, `lock.level === "final"`, every candidate `verification_status` not in `("entered", "rejected")`, canonical `exam_schedules` term/class/subject match.
- **Graceful pre-integration behaviour:** If `ack_exam_results_handoff` returns `PGRST202` / `42883` (Module 9 migration not yet merged into the current DB), `createModule9AckAdapter` records `ack_status = 'pending'` without fabricating an acknowledgement.

---

## 8. Module 25 Document Integration Status

Read-only inspection of frozen `feat/m25-documents-certificates` (`c120d25`):
- `issued_certificates.certificate_type` CHECK allows only `('tc','bonafide','character','study','achievement','migration')` and provides no `report_card` certificate type or external report-card vault endpoint.
- Per protocol, Module 25 was **not modified** and no competing document vault was created.
- **Proposed extension contract (`report-card-document.v1`):**
  - Input: `{ tenant_id, report_card_version_id, student_id, academic_session_id, exam_term_id, version_number, payload_sha256, rendered_html_or_pdf_bytes }`
  - Output: `{ artifact_id, vault_key, sha256_hash, verification_token, status }`
- Until approved and implemented in Module 25, `requestReportCardDocumentViaM25` returns `{ status: "pending_m25_contract", contract: "report-card-document.v1", enabled: false }`.

---

## 9. Event Contracts and Outbox Behaviour

Registered in `core.results` (`lib/plugins/registry.ts`) and handled in `core/events/handlers.ts`:
- `result.calculated` (idempotency: `result.calculated:<batch_id>:v<optimistic_version>`)
- `result.submitted_for_moderation` (idempotency: `result.moderation:<batch_id>:v<optimistic_version>`)
- `result.approved` (idempotency: `result.approved:<batch_id>`)
- `result.published` (emitted **inside** `publish_result_batch` transaction; idempotency: `result.published:<batch_id>`)
- `result.amended` (emitted **inside** `publish_result_batch` transaction; idempotency: `result.amended:<batch_id>`)
- `report_card.generated` (emitted **inside** `publish_result_batch` transaction; idempotency: `report_card:<report_card_version_id>`)
- `report_card.reissued` (emitted **inside** `publish_result_batch` transaction; idempotency: `report_card:<report_card_version_id>`)

Note: Non-publication events (`result.calculated`, `result.submitted_for_moderation`, `result.approved`) are emitted via `public.emit_domain_event` immediately after the batch state update via Supabase JS client (not wrapped in a single multi-statement SQL transaction).

---

## 10. Security and RLS Evidence

- All 9 tables: `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`.
- `tenant_id uuid not null references public.tenants(id) on delete cascade` with tenant-leading indexes and composite `(tenant_id, id)` foreign keys preventing cross-tenant references (`23503` verified in PGlite).
- Zero privileges for `PUBLIC` and `anon`; `authenticated` is `SELECT`-only; `service_role` only executes `public.publish_result_batch`.
- All `auth.uid()` calls wrapped as `(select auth.uid())`.
- All `SECURITY DEFINER` functions pin `SET search_path = ''` and revoke `EXECUTE` from `public`, `anon`, `authenticated`.
- RBAC separation verified: `results:configure`, `results:approve`, `results:publish` are strictly in `PRINCIPAL_ONLY` (`principal`, `super_admin`); `admin_staff` receives only `results:process`, `results:submit`, `results:moderate`; `teacher` receives only `results:submit`, `results:moderate`; `parent` and `student` receive `report_cards:read` only.
- `tests/security/api-v1-guard.test.ts` (28/28) and `tests/security/migrations-guard.test.ts` (222/222) pass.

---

## 11. Test Results

| Command | Exit | Actual Result |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | `0` | Clean, zero errors. |
| `npm run lint` (`eslint .`) | `0` | Clean, 0 errors, 0 warnings (re-run after removing unused `_input` warning in `m25-document-adapter.ts`). |
| `npm run test -- tests/unit/module10-results.test.ts tests/db/module10-results.test.ts tests/security/api-v1-guard.test.ts tests/security/migrations-guard.test.ts` | `0` | **4/4 files, 273/273 tests passed** (unit 19, api-v1-guard 28, migrations-guard 222, db/PGlite 4). |
| Full `npm run test` (`vitest run`) | `1` | **81/83 files, 1,517/1,519 tests passed** before fixing `tests/unit/sprint1.test.ts` (missing `"core.results"` in expected plugin list). |
| `npm run test -- tests/unit/sprint1.test.ts` (post-fix) | `0` | **1/1 file, 25/25 tests passed**. |
| Full suite **pre-existing unrelated failure** (left untouched) | — | `tests/desk-modules-services.test.ts > complaints service > overdue: lists open tickets past their SLA with an escalation level` (`Expected: "overdue"`, `Received: "escalated_to_principal"`, pre-existing date-sensitive test). |
| `node tests/db/module10-concurrency.pg.mjs` | `0` | Printed `SKIP: DATABASE_URL not set; multi-connection Module 10 PostgreSQL concurrency test not executed.` |

Note: `tests/unit/sprint1.test.ts` was re-run individually after its 1-line fix; a second full 118s suite run was not executed after that edit.

---

## 12. Concurrency Testing Evidence

- **Prepared:** `tests/db/module10-concurrency.pg.mjs` tests two simultaneous `publish_result_batch` calls across separate PostgreSQL pool connections on the same approved batch (expects exactly one `replayed: false` and one `replayed: true`). It refuses non-local hosts (`127.0.0.1`, `localhost`, `::1` only).
- **Local execution status:** **BLOCKED / NOT EXECUTED** — local environment lacks PostgreSQL server, Docker, Podman, Supabase CLI, and WSL access.
- PGlite tests are single-connection and **do not** constitute proof of multi-connection concurrency safety.

---

## 13. External Dependencies and Blockers

1. **Module 9 integration:** `ack_exam_results_handoff` RPC and `exam_results_handoffs` table exist on `feat/m09-examinations-agent02` (`f748786`), not yet merged into this base commit.
2. **Module 25 extension:** `report-card-document.v1` contract requires approval before adding `report_card` support to frozen Module 25 (`c120d25`).
3. **Multi-connection PostgreSQL concurrency:** Requires CI or disposable local PostgreSQL to execute `tests/db/module10-concurrency.pg.mjs`.
4. **Live Supabase Auth / PostgREST / Storage verification:** Required in a staging/local Supabase environment before release.
5. **Frontend UI:** Explicitly deferred out of scope for this phase.

---

## 14. Exact Changed-File List (Single Feature Commit)

### Modified shared files (additive integration matrix)
- `lib/auth/rbac.ts` — added 6 permissions (`results:configure`, `results:process`, `results:submit`, `results:moderate`, `results:approve`, `results:publish`); `configure`/`approve`/`publish` in `PRINCIPAL_ONLY`; `process`/`submit`/`moderate` in `ALL_MANAGEMENT`; `submit`/`moderate` for `teacher`.
- `lib/plugins/registry.ts` — registered `core.results` (tier `core`, deps `["core.academics","core.sis","core.exams"]`, 6 permissions + `report_cards:read`, 7 events).
- `core/events/handlers.ts` — added handlers for all 7 Module 10 event types.
- `tests/security/migrations-guard.test.ts` — added 9 Module 10 tables; `scoped.length` updated `190 → 199` (merge total with M09 + M25 will be `237`).
- `tests/unit/sprint1.test.ts` — added `"core.results"` to expected `CORE_PLUGINS` key list.

### Created files
- `supabase/migrations/20261219010001_m10_results_report_cards.sql`
- `lib/modules/results/schemas.ts`
- `lib/modules/results/engine.ts`
- `lib/modules/results/m9-handoff-adapter.ts`
- `lib/modules/results/m25-document-adapter.ts`
- `lib/modules/results/events.ts`
- `lib/modules/results/service.ts`
- `app/api/v1/results/policies/route.ts`
- `app/api/v1/results/policies/[id]/approve/route.ts`
- `app/api/v1/results/handoffs/route.ts`
- `app/api/v1/results/batches/route.ts`
- `app/api/v1/results/batches/[id]/calculate/route.ts`
- `app/api/v1/results/batches/[id]/submit/route.ts`
- `app/api/v1/results/batches/[id]/moderate/route.ts`
- `app/api/v1/results/batches/[id]/remarks/route.ts`
- `app/api/v1/results/batches/[id]/approve/route.ts`
- `app/api/v1/results/batches/[id]/reject/route.ts`
- `app/api/v1/results/batches/[id]/publish/route.ts`
- `app/api/v1/results/batches/[id]/amend/route.ts`
- `app/api/v1/results/moderations/[id]/decide/route.ts`
- `app/api/v1/results/report-card-versions/route.ts`
- `app/api/v1/results/report-card-versions/[id]/route.ts`
- `app/api/v1/results/report-card-versions/[id]/document-handoff/route.ts`
- `tests/unit/module10-results.test.ts`
- `tests/db/module10-results.test.ts`
- `tests/db/module10-concurrency.pg.mjs`
- `docs/MODULE_10_RESULTS_REPORT_CARDS.md`

---

## 15. Known Limitations and Recommended Next Slices

1. **Moderation delta application:** Add explicit, policy-governed application of approved `grace_marks` / `scaling` proposals into a new recalculation revision (never mutating raw Module 9 marks).
2. **Optimistic concurrency guard on batch transitions:** Add `.eq("optimistic_version", batch.optimistic_version)` on status updates (`submit`, `approve`, `reject`, `calculate`) to eliminate lost-update races even at the REST layer.
3. **Atomic event emission for pre-publication transitions:** Optionally wrap `calculate`, `submit`, and `approve` + `emit_domain_event` in SQL RPCs to guarantee strict transactional outbox atomicity across all 7 events (currently guaranteed strictly for `publish_result_batch`).
4. **Combined integration test:** Once M09 (`f748786`), M25 (`c120d25`), and M10 are merged in an integration branch, run live `request_exam_results_handoff` → `ingestHandoff` → `ack_exam_results_handoff` end-to-end and bump `migrations-guard.test.ts` `scoped.length` to `237`.
5. **Module 25 contract approval:** Approve and implement `report-card-document.v1` for vault PDF storage and QR verification of official report cards.
6. **Multi-connection PG CI job:** Execute `tests/db/module10-concurrency.pg.mjs` against a real disposable PostgreSQL 16+ instance in CI.
