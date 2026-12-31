# Module 13 — HR & Payroll — Final Backend Report

- **Agent:** `DRONAIQ-AGENT-03` (Antigravity / Gemini)
- **Module:** Module 13 — HR & Payroll
- **Branch:** `feat/m13-hr-payroll-agent03`
- **Worktree:** `C:\Users\Hello\Downloads\dronaiq-m13-agent03`
- **Base Commit SHA:** `9756769b4a59b0cbf73ee299b75a0dbad488d97d`
- **Final Commit SHA:** See handover summary / `git rev-parse HEAD` on `feat/m13-hr-payroll-agent03`
- **Final Verdict:** **BACKEND COMPLETE** (with external DB concurrency and live deployment dependencies honestly documented below)

---

## 1. Preserved Existing Functionality (Untouched)

All pre-existing Module 13 foundation tables and APIs in `supabase/migrations/20261129000032_hr_leave_recruitment_payroll.sql` and existing routes were preserved without breaking changes:

- **Tables preserved (`032`):** `leave_policies`, `staff_leave_balances`, `staff_leave_requests`, `job_openings` (Module 14), `job_applications` (Module 14), `staff_salary_structures`, `payroll_runs`, `payroll_slips`.
- **RPC preserved (`032`):** `public.approve_staff_leave`.
- **Existing routes preserved:** 27 routes under `app/api/v1/{leave,payroll,recruitment,staff,staff-attendance}/`.
- **Existing services preserved:** `lib/modules/payroll/engine.ts`, `lib/modules/leave/*`, `lib/modules/staff/*`.
- **Existing plugin & RBAC reused:** `core.hr` (`hr:office`, `hr:staff`, `hr:approve`, `payroll:manage`) — no RBAC or `sprint1.test.ts` modifications required.

---

## 2. New Migration & Database Objects

**Migration:** `supabase/migrations/20261219013001_m13_hr_payroll.sql` (dedicated `013xxx` namespace, collision-free with base `001`–`046`, M25 `047`/`025002`, M09 `048`–`051`, M10 `010xxx`, M11 `011xxx`, and M12 `012xxx`).

### 10 New Tenant-Scoped Tables (`ENABLE + FORCE ROW LEVEL SECURITY`)

1. `public.hr_statutory_policies` — versioned Indian statutory policies (EPF wage cap/bps, ESIC gross ceiling/bps, PT slabs JSON, gratuity min years/max paise, effective dates, `is_locked` immutability trigger raising `55000`).
2. `public.hr_work_shifts` — configurable work shifts, break minutes, minimum full-day minutes, and overtime thresholds.
3. `public.hr_employee_records` — extended employee HR master (reporting manager FK with self-cycle check, campus code, employment type, pay grade, confirmation date, shift FK, masked `pan_last4`/`bank_account_last4`/`bank_ifsc`, UAN/ESIC refs; no raw PAN/bank/Aadhaar numbers stored).
4. `public.hr_employment_events` — append-only employment lifecycle history (`joining`, `confirmation`, `transfer`, `promotion`, `salary_revision`, `suspension`, `resignation`, `separation`, `retirement`; update/delete blocked with `55000`).
5. `public.hr_loans` — employee loans and salary advances with idempotency key and DB-enforced maker-checker constraint (`approved_by <> requested_by`).
6. `public.hr_loan_repayments` — append-only loan recovery ledger (`55000` on update/delete) with unique tenant-scoped idempotency key.
7. `public.hr_reimbursements` — expense claims with private vault key CHECK constraint, idempotency key, and DB-enforced maker-checker (`decided_by <> requested_by`).
8. `public.hr_payroll_adjustments` — bonuses, incentives, overtime, arrears, salary-revision diffs, and deductions with maker-checker constraint.
9. `public.hr_fnf_settlements` — full-and-final separation settlements with stored generated `net_payable_paise`, maker-checker constraint, and immutability trigger once `status = 'finalized'` (`55000`).
10. `public.hr_employee_documents` — secure document metadata restricted to private relative vault keys (no external URLs or path traversal).

### 6 Atomic `SECURITY DEFINER` RPCs (`SET search_path = ''`, `service_role` only)

1. `public.hr_decide_loan` — row-locked (`FOR UPDATE`) approve/reject with maker-checker enforcement (`P0403`) and state guard (`P0409`).
2. `public.hr_record_loan_recovery` — idempotent loan recovery deduction, prevents over-recovery (`P0422`), settles loan to `'settled'` at balance `0`, appends immutable repayment row.
3. `public.hr_decide_reimbursement` — row-locked maker-checker decision; emits `hr.reimbursement.approved` domain event via outbox on approval.
4. `public.hr_encash_leave` — row-locked leave encashment preventing over-encashment (`P0409`) with DPDP audit entry.
5. `public.hr_finalize_fnf_settlement` — idempotent maker-checker finalization; marks `staff_profiles.status = 'exited'`, appends `'separation'` lifecycle event, emits `hr.fnf.finalized`, locks row immutably.
6. `public.hr_emit_payroll_accounting_handoff` — verifies `payroll_runs.status in ('approved', 'locked')` (`P0409` otherwise), aggregates `payroll_slips`, and idempotently emits `payroll.approved` (`contract: 'payroll-accounting-handoff.v1'`).

---

## 3. Application Layer & REST APIs

### Services & Engine
- `lib/modules/hr/schemas.ts` — strict Zod schemas (`.strict()` rejecting unknown fields such as `tenant_id`), shared `privateVaultKey` refinement rejecting `http://`, `https://`, `data:`, leading `/`, and `..` on both employee documents and reimbursement receipts, masked PAN/bank/IFSC validation.
- `lib/modules/hr/engine.ts` — deterministic policy-driven `computeStatutoryDeductions` (EPF cap + ESIC whole-rupee ceil), `computeGratuityPaise` (Payment of Gratuity Act `(15/26) * basic_da * years`, eligibility + policy cap), `computeShiftAttendance`, and `computeFnfNetPayable`.
- `lib/modules/hr/service.ts` — `createHrService(db)` wrapping all 6 RPCs, role checks, self-staff ownership enforcement for non-HR-admin callers submitting loans/reimbursements, `getSelfProfile`, `getHrSummary`, and safe SQL-error mapping (including `22P02` -> 422, `23503` -> 409).

### 17 New REST API Routes (`app/api/v1/hr/**`, all `tenantRoute(..., "core.hr", ...)`)

| Method & Path | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/hr/statutory-policies` | `hr:office` | List versioned statutory policies |
| `POST /api/v1/hr/statutory-policies` | `hr:approve` | Create next statutory policy version |
| `GET /api/v1/hr/shifts` | `hr:staff` | List active work shifts |
| `POST /api/v1/hr/shifts` | `hr:office` | Create work shift |
| `POST /api/v1/hr/employees` | `hr:office` | Upsert extended employee HR record (masked refs only) |
| `POST /api/v1/hr/employees/events` | `hr:office` | Append employment lifecycle event |
| `POST /api/v1/hr/employees/documents` | `hr:office` | Register private vault document metadata |
| `GET /api/v1/hr/me` | `hr:staff` | Employee self-service profile, events, loans, claims, docs |
| `POST /api/v1/hr/loans` | `hr:staff` | Request loan/advance (self-scoped for non-HR-admin; idempotent) |
| `POST /api/v1/hr/loans/[id]/decide` | `hr:approve` | Maker-checker loan approval/rejection |
| `POST /api/v1/hr/loans/[id]/recover` | `payroll:manage` | Idempotent loan recovery deduction |
| `POST /api/v1/hr/reimbursements` | `hr:staff` | Submit reimbursement claim (self-scoped for non-HR-admin; idempotent) |
| `POST /api/v1/hr/reimbursements/[id]/decide` | `hr:approve` | Maker-checker claim decision + outbox event |
| `POST /api/v1/hr/adjustments` | `payroll:manage` | Create bonus/incentive/OT/arrear/revision/deduction adjustment |
| `POST /api/v1/hr/leave/encash` | `hr:approve` | Atomic leave encashment |
| `POST /api/v1/hr/fnf` | `payroll:manage` | Prepare draft FnF settlement |
| `POST /api/v1/hr/fnf/[id]/finalize` | `hr:approve` | Finalize FnF (maker-checker, exit staff, immutable, outbox) |
| `POST /api/v1/hr/payroll-runs/[id]/accounting-handoff` | `hr:approve` | Emit `payroll-accounting-handoff.v1` to Module 12 |
| `GET /api/v1/hr/summary` | `hr:office` | HR & workforce summary analytics |

*(17 route files exposing 19 method handlers.)*

---

## 4. Shared-File Changes & Migration Reconciliation

- **Modified shared file:** `tests/security/migrations-guard.test.ts` — registered the 10 new `hr_*` tables and incremented `scoped.length` from `190` to `200`.
- **Projected merged `scoped.length` across local branches (excluding unavailable Module 1 `063`–`066`):** Base `190` + M25 `14` + M09 `24` + M10 `9` + M11 `10` + M12 `6` + M13 `10` = `263`.

---

## 5. Cross-Module Integration Contracts

- **Module 12 (Finance & Accounting):** `hr_emit_payroll_accounting_handoff` emits `domain_events` type `payroll.approved` with `contract: "payroll-accounting-handoff.v1"`, `idempotency_key: "payroll.approved:<payroll_run_id>"`, `payroll_run_id`, `pay_year`, `pay_month`, `staff_count`, `total_gross_paise`, `total_deductions_paise`, `total_net_paise`.
- **Module 14 (Recruitment):** `job_openings` and `job_applications` left untouched.
- **Module 25 (Documents & Certificates):** Only relative private storage keys are stored in `hr_employee_documents.storage_key` and `hr_reimbursements.receipt_vault_key`. No duplicate document vault created.
- **Module 18 (Communications) / Module 28 (Multi-Campus):** No direct external sends; `campus_code` stored cleanly without duplicating campus hierarchy ownership.

---

## 6. Verification Evidence

### Passed
- `npm run typecheck` (`tsc --noEmit`): **PASS** (exit code 0) — re-run after final `schemas.ts` edit.
- `npm run lint` (`eslint .`): **PASS** (exit code 0) — re-run after final `schemas.ts` edit.
- Full Vitest suite (`npm run test`, initial run prior to `schemas.ts` vault-key refinement and `'CBSE'` enum casing fix in Module 13 tests): **80/83 files passed**, including `tests/security/migrations-guard.test.ts` and `tests/db/phase7-migrate.test.ts` (8/8).
- Targeted Module 13 re-run after fixes (`vitest run tests/unit/module13-hr.test.ts tests/db/module13-hr.test.ts`): **2/2 files, 17/17 tests passed** (10 unit + 7 PGlite DB/RLS/maker-checker/immutability/outbox tests in 3.39s).

### Failed (Pre-Existing, Unrelated — Untouched)
- `tests/desk-modules-services.test.ts > complaints service > overdue: lists open tickets past their SLA with an escalation level` (`Expected: "overdue"`, `Received: "escalated_to_principal"`).

### Skipped / Not Executed Externally
- `node tests/db/module13-concurrency.pg.mjs`: **SKIPPED** (`DATABASE_URL is not set`). Local environment has `@electric-sql/pglite` only (no PostgreSQL server, Docker, Podman, Supabase CLI, or Redis).
- Full Vitest suite was **not** re-run a second time after the 2-file Module 13 fix (`lib/modules/hr/schemas.ts`, `tests/db/module13-hr.test.ts`, `tests/db/module13-concurrency.pg.mjs`).

---

## 7. Remaining External Dependencies & Honest Limitations

1. **Multi-connection PostgreSQL concurrency verification:** Harness prepared (`tests/db/module13-concurrency.pg.mjs`); must be executed against a real disposable local PostgreSQL instance with migrations applied.
2. **Module 12 live consumer wiring:** `payroll-accounting-handoff.v1` outbox event is emitted atomically and idempotently; final end-to-end consumer test runs during multi-branch integration with `feat/m12-finance-accounting-agent03`.
3. **Private object storage signing:** Document and receipt metadata validate private relative vault keys; signed download/upload flows depend on the production storage provider.
4. **Live statutory rate governance:** Statutory policies are versioned and tenant-configurable; schools must configure and lock the effective rates applicable to their state/jurisdiction before payroll runs.

---

## 8. Isolation & Security Confirmation

- No production Supabase, hosted database, live server, `.env*`, credentials, or real employee data were accessed.
- No frontend files were modified.
- No other agent's branch (`feat/m25-documents-certificates`, `feat/m09-examinations-agent02`, `feat/m10-results-report-cards-agent03`, `feat/m11-fees-collections-agent03`, `feat/m12-finance-accounting-agent03`, or `main`) was modified.
- No PR, merge, or deployment was performed.
