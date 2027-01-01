# DronaIQ Browser QA Defect Register

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Last Updated:** 2026-12-25  

## Active Environment / Execution Blockers

### QA-ENV-001 (Blocker) — No Running Local/Staging Server or Synthetic Staging Accounts
- **Scope:** All 38 modules (`e2e/journeys/principal-e2e.spec.ts`, `e2e/security/access-control.spec.ts`, `e2e/journeys/core-workflows.spec.ts`).
- **Observed Evidence:** Local port checks confirmed `127.0.0.1:3000`, `3001`, `5432`, `54321`, and `54322` are closed. Per security boundaries, `.env.local` is never read and production credentials/databases are never used.
- **Impact:** Live authenticated browser assertions cannot execute until a local or allowlisted non-production staging Next.js + Supabase/PostgreSQL server is started and synthetic `QA_<ROLE>_EMAIL` / `QA_<ROLE>_PASSWORD` variables are supplied.
- **Resolution:** Provision local Supabase + Next.js (see `docs/DRONAIQ_PLAYWRIGHT_ENVIRONMENT.md`), run `npm run qa:setup`, then execute `npm run test:e2e`.

### QA-ENV-002 (Integration Scope) — Feature Branches Not Yet Integrated into a Single Staging Candidate
- **Scope:** Modules whose new frontends or fixes reside on isolated feature branches (`M26`, `M27`, `M28`, `M30`, `M35`, Batch 1–5 remediations, and cross-agent `M16`, `M17`, `M18`, `M21`, `M25`).
- **Impact:** `qa/playwright-authenticated-browser-qa-neon` is based on `fix/def-shared-001-local-fonts` (`f2d30f79`, originating from `main`). Individual module branches must be tested via disposable detached worktrees (see `docs/DRONAIQ_PLAYWRIGHT_BRANCH_COMPATIBILITY.md`), and cross-module journeys require an explicitly approved integration candidate.

### QA-ENV-003 (Host Infrastructure Blocker — Verified Wave 0.1) — Local Database / Supabase Tooling Not Installed on Workstation
- **Scope:** Local Supabase/PostgreSQL provisioning (`scripts/qa/setup-local-qa.mjs` and live `npm run test:e2e`).
- **Observed Evidence:** Direct command probe on 2026-12-25 confirmed `docker=NOT_FOUND`, `supabase=NOT_FOUND`, `psql=NOT_FOUND`, and `pg_ctl=NOT_FOUND` on this Windows host.
- **Impact:** A live local PostgreSQL/Supabase instance cannot be started from within this workstation/sandbox until Docker Desktop + Supabase CLI (or local PostgreSQL) is installed, or an isolated non-production staging target is explicitly allowlisted via `QA_ALLOWED_HOSTS`.
- **Policy Compliance:** Per Task D, backend success is **not** simulated with hardcoded frontend mocks; all affected modules remain honestly `BLOCKED` or `NOT_TESTED`.

## Browser Functional Defects

*No live browser functional defects logged yet because live execution is currently `BLOCKED` by `QA-ENV-001` and `QA-ENV-003`.*
