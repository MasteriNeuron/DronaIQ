# DronaIQ Module 11 — Fees & Collections (Final Backend Report)

**Agent:** `DRONAIQ-AGENT-03` (Antigravity)  
**Branch:** `feat/m11-fees-collections-agent03`  
**Worktree:** `C:\Users\Hello\Downloads\dronaiq-m11-agent03`  
**Base SHA:** `9756769b4a59b0cbf73ee299b75a0dbad488d97d`  
**Final Verdict:** **`BACKEND COMPLETE`** (Frozen — ready for independent review and integration. **Production readiness is NOT claimed** while real PostgreSQL concurrency, live payment-provider sandbox/webhook, and live Supabase verification remain pending.)  
**Production access / live credentials / PR / merge / deploy:** **NONE**

---

## 1. Preserved Existing Code + Added Capabilities

### Preserved (untouched core, 100% compatible)
- `20261128000013_fee_recovery.sql`: `fee_structures`, `student_invoices` (generated `balance_paise` preserved and now automatically deducts approved `waiver_paise` & applies `adjustment_paise`), `fee_collect_requests`, `upi_mandates`, `fee_payments`, `fee_payment_allocations`.
- `20261129000027_payments_messaging_mis_portals.sql`: `payment_gateway_orders`, `payment_refunds` (maker-checker CHECK), `handleGatewayWebhook`, `createPaymentsService`, `createDuesService`.
- `20261128000016_principal_pulse.sql`: `public.pulse_fee_aging` cleanly dropped and recreated identically with `security_invoker = true` and exact grants after updating `student_invoices.balance_paise`.
- `lib/modules/finance/*`: General-ledger double-entry accounting remains strictly owned by Module 12.

### Real Defect Fixed in Existing RLS
- Legacy `013` `student_invoices_select_finance` and `fee_payments_select_finance` omitted `'accountant'`. Added additive `student_invoices_select_accountant` and `fee_payments_select_accountant` (covering `accountant` and `trustee`) plus `student_invoices_select_parent_student` and `fee_payments_select_parent_student`.

### Implemented in Module 11 (`20261219011001_m11_fees_collections.sql`)
1. **10 new tenant-scoped `FORCE RLS` tables** (dedicated `011xxx` namespace, zero collisions):
   - `fee_heads`, `fee_plan_installments`, `fee_assignments`
   - `fee_concession_policies`, `fee_waiver_requests` (DB maker-checker CHECK + immutability guard), `fee_adjustments` (disputes & adjustments, DB maker-checker CHECK + guard)
   - `fee_receipts` (content-immutability trigger `55000`, `reversed → issued` blocked)
   - `fee_ledger_entries` (append-only trigger `55000`)
   - `fee_reconciliation_runs`, `fee_reconciliation_items`
2. **7 atomic `SECURITY DEFINER` RPCs** (`SET search_path = ''`, `service_role` only):
   - `public.fee_generate_demands(...)` — idempotent batch demand generation, installment support, sibling concessions, advance sweep, ledger entries, emits `fee.demand.generated`.
   - `public.fee_record_payment_v2(...)` — core-safe (does not require `fee_recovery` add-on), advisory-locked, idempotent on `idempotency_key` & `(provider, provider_txn_id)`, FIFO + optional target invoice allocation, advance credit (`unallocated_paise`), immutable receipt with SHA-256, append-only ledger entry, emits `fee.payment.received`.
   - `public.fee_reverse_payment(...)` — principal/super_admin only, re-opens allocated invoices, marks payment & receipt `'reversed'`, appends reversing ledger entry, emits `fee.payment.reversed`.
   - `public.fee_decide_waiver(...)` — maker-checker (`P0403`), balance cap (`P0422`), atomically updates `student_invoices.waiver_paise` (and generated `balance_paise`), ledger entry, emits `fee.waiver.applied`.
   - `public.fee_decide_adjustment(...)` — maker-checker (`P0403`), supports `credit`, `debit`, `late_fee_waiver`, `dispute_hold`, `write_off`, ledger entry, emits `fee.adjustment.applied`.
   - `public.fee_get_no_dues_status(p_tenant_id, p_student_id, p_as_of)` — authoritative **Module 25 No-Dues contract (`fees-no-dues.v1`)** reading true `student_invoices.balance_paise` + active `dispute_hold` adjustments (`cleared | pending | disputed`).
   - `public.fee_reconcile_settlement(...)` — classifies `matched`, `amount_mismatch`, `missing_internal`, `duplicate`, emits `fee.reconciliation.completed`.
3. **Zero sensitive card storage:** `assertNoCardCredentials(...)` rejects `card_number`, `pan`, `cvv`, `cvc`, `expiry`, `exp_month`, `exp_year`, `pin`.
4. **Module 11 files:** `lib/modules/fees/{schemas,engine,events,service}.ts`.

---

## 2. REST API Endpoints & Permissions (15 routes under `app/api/v1/fees/**`)

All handlers wrap `tenantRoute(..., "core.fees", ...)` and never read `tenant_id` from requests.

| Method & Path | Permission | Purpose |
| --- | --- | --- |
| `GET/POST /api/v1/fees/heads` | `fees:read` / `fees:manage` | Fee head catalogue |
| `GET/POST /api/v1/fees/structures` | `fees:read` / `fees:manage` | Academic-year fee structures |
| `POST /api/v1/fees/installments` | `fees:manage` | Installment schedule (total validated) |
| `POST /api/v1/fees/assignments` | `fees:manage` | Class/campus/student fee assignment |
| `POST /api/v1/fees/demands` | `fees:manage` | Idempotent demand/invoice generation |
| `POST /api/v1/fees/payments` | `fees:collect` | Core payment recording (FIFO, receipt, ledger) |
| `POST /api/v1/fees/payments/[id]/reverse` | `fees:approve` (principal/super_admin) | Payment reversal |
| `GET/POST /api/v1/fees/concessions` | `fees:read` / `fees:approve` | Concession/scholarship policies |
| `POST /api/v1/fees/waivers` | `fees:manage` | Request waiver/concession |
| `POST /api/v1/fees/waivers/[id]/decide` | `fees:approve` | Maker-checker waiver decision & apply |
| `POST /api/v1/fees/adjustments` | `fees:manage` | Request adjustment / dispute hold |
| `POST /api/v1/fees/adjustments/[id]/decide` | `fees:approve` | Maker-checker adjustment/dispute decision |
| `GET /api/v1/fees/students/[studentId]/statement` | `fees:read \| fees:read_own` | Scoped statement, receipts, ledger & aging (`404` on unauthorized) |
| `GET /api/v1/fees/students/[studentId]/no-dues` | `fees:read \| fees:read_own` | Authoritative `fees-no-dues.v1` contract |
| `GET/POST /api/v1/fees/reconciliation` | `fees:reconcile` | Settlement reconciliation runs & execution |

### RBAC Matrix Added (`lib/auth/rbac.ts`)
- `fees:approve`: `principal`, `super_admin` **only**.
- `fees:manage`, `fees:reconcile`: `super_admin`, `principal`, `accountant`.
- `fees:collect`: `super_admin`, `principal`, `accountant`, `admin_staff`.
- `fees:read`: `super_admin`, `principal`, `accountant`, `admin_staff`, `trustee`.
- `fees:read_own`: `parent`, `student`.

---

## 3. Verification Matrix

| Check | Status | Result |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | **PASSED** | Exit `0`, zero errors. |
| `npm run lint` (`eslint .`) | **PASSED** | Exit `0`, 0 errors, 0 warnings. |
| Module 11 unit suite (`tests/unit/module11-fees.test.ts`) | **PASSED** | 7/7 passed. |
| Module 11 DB/PGlite suite (`tests/db/module11-fees.test.ts`) | **PASSED** | 5/5 passed (idempotency, sibling discount, FIFO, immutable receipts/ledger, reversal, reconciliation, waiver/dispute maker-checker, `student_invoices.balance_paise` + `fees-no-dues.v1`, cross-tenant FK `23503`, anon `42501`, RLS across all roles & tenants). |
| Security & migration guards (`api-v1-guard`, `migrations-guard`, `sprint1`) | **PASSED** | 28/28 + 223/223 (`scoped.length = 200`) + 25/25 passed. |
| Full Vitest suite (`vitest run`) | **PASSED (1 pre-existing unrelated failure)** | **82/83 files, 1,508/1,509 tests passed**. |
| Unrelated pre-existing failure (`tests/desk-modules-services.test.ts > complaints service > overdue`) | **FAILED (pre-existing, untouched)** | `Expected: "overdue"`, `Received: "escalated_to_principal"`. |
| Multi-connection PostgreSQL concurrency (`tests/db/module11-concurrency.pg.mjs`) | **SKIPPED / NOT EXECUTED** | `DATABASE_URL` not set (no local PG / Docker / Podman / WSL). |
| Live gateway sandbox/webhook & live Supabase Auth/Storage | **NOT EXECUTED** | Prohibited / unavailable locally. |

---

## 4. Migration Count Note (Local Base + Module 11)
- Base (`9756769`): 190 tenant-scoped tables.
- Module 11 (`20261219011001`): **+10** → **`200`** (`migrations-guard.test.ts` updated).
- Cross-branch projected count when merging M25 (+14), M09 (+24), M10 (+9), and M11 (+10) on base 190: **`247`** (excluding Module 1 `063`–`066`, which is not present in local refs).

---

## 5. External Dependencies & Boundaries
1. Execute `tests/db/module11-concurrency.pg.mjs` against a real disposable PostgreSQL 16+ database in CI.
2. Live payment gateway (Razorpay/Cashfree) sandbox webhook testing with real provider keys in staging.
3. Integration test confirming Module 25 (`c120d252`) reads `student_invoices.balance_paise` / `fees-no-dues.v1` and Module 12 consumes `fee.payment.received` / `fee.payment.reversed` / `fee.waiver.applied` / `fee.adjustment.applied`.
4. Module 15 (Transport) charges remain strictly owned by Module 15; Module 18 owns communication delivery.
5. Frontend UI explicitly out of scope.

---

## 6. Changed-File List (Single Feature Commit)
- **Modified:** `lib/auth/rbac.ts`, `lib/plugins/registry.ts`, `core/events/handlers.ts`, `tests/security/migrations-guard.test.ts`, `tests/unit/sprint1.test.ts`
- **Created:** `supabase/migrations/20261219011001_m11_fees_collections.sql`, `lib/modules/fees/{schemas,engine,events,service}.ts`, 15 route files under `app/api/v1/fees/**`, `tests/unit/module11-fees.test.ts`, `tests/db/module11-fees.test.ts`, `tests/db/module11-concurrency.pg.mjs`, `docs/MODULE_11_FEES_COLLECTIONS_FINAL_REPORT.md`
