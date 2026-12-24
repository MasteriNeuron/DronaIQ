# DronaIQ Browser QA Defect Register

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Last Updated:** 2026-12-24  

## Active Environment / Execution Blockers

### QA-ENV-001 (Blocker) — No Running Local/Staging Server or Synthetic Staging Accounts in Sandbox
- **Scope:** All 38 modules (`e2e/journeys/principal-e2e.spec.ts` and subsequent waves).
- **Observed Evidence:** Local port checks confirmed `127.0.0.1:3000`, `3001`, `5432`, `54321`, and `54322` are closed. Per security boundaries, `.env.local` is never read and production credentials/databases are never used.
- **Impact:** Live authenticated browser assertions cannot execute until a local or synthetic staging Next.js + Supabase/PostgreSQL server is started and synthetic `QA_<ROLE>_EMAIL` / `QA_<ROLE>_PASSWORD` variables are supplied.
- **Resolution:** Start a non-production staging instance (pointing to a non-production Supabase/Postgres database seeded with synthetic role accounts), then execute `PLAYWRIGHT_BASE_URL=... QA_PRINCIPAL_EMAIL=... QA_PRINCIPAL_PASSWORD=... npm run test:e2e:principal`.

### QA-ENV-002 (Integration Scope) — Feature Branches Not Yet Integrated into a Single Staging Candidate
- **Scope:** Modules whose new frontends or fixes reside on isolated feature branches (`M26`, `M27`, `M28`, `M30`, `M35`, Batch 1–5 remediations, and cross-agent `M16`, `M17`, `M18`, `M21`, `M25`).
- **Impact:** Executing Playwright against `fix/def-shared-001-local-fonts` (`origin/main` + local fonts) validates the core console and existing `main` routes, but full 38-module browser verification requires an integrated staging branch containing all approved module branches.

## Browser Functional Defects

*No live browser functional defects logged yet because Wave 0 live execution is currently `BLOCKED` by `QA-ENV-001`.*
