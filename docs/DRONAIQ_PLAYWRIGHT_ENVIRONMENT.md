# DronaIQ Safe Local QA Environment & Safety Guard

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Base Commit:** `fix/def-shared-001-local-fonts` @ `f2d30f79c0f5a0042a6fe09415a36c5e6e1eba21`  
**Date:** 2026-12-25  

## 1. Environment Safety Guard (Fail-Closed)

Both `playwright.config.ts` and `e2e/fixtures/identities.ts` enforce `e2e/fixtures/envGuard.ts` (verified by `tests/unit/qa-env-guard.test.ts`):

- **Allowed Target Hosts:** Only `localhost`, `127.0.0.1`, `[::1]`, or an explicitly allowlisted non-production host in `QA_ALLOWED_HOSTS`.
- **Hard-Denied Production/Hosted Suffixes:** Production DronaIQ domains and hosted Supabase/Vercel domains are **unconditionally rejected**—even if placed in `QA_ALLOWED_HOSTS`.
- **Credential Allowlist:** `QA_<ROLE>_EMAIL` must match `QA_ALLOWED_EMAIL_DOMAINS` (default: `synth.dronaiq.local`, `qa.local`, `example.invalid`). Real user emails and production domains are rejected before any login attempt.
- **No `.env.local` Inspection:** Neither Playwright nor `scripts/qa/*` reads `.env.local` or production secrets.

## 2. Reproducible Local Stack Requirements

To run live authenticated browser QA without touching production:

1. **Local Supabase / PostgreSQL:** Start an isolated local Supabase stack (`supabase start`, local API port `54321`, local PostgreSQL port `54322`) and apply repository migrations locally (`supabase db reset` or `npm run db:migrate` against the local DB only — **never hosted migrations**).
2. **Seed Synthetic School, Campuses & 12 Identities:**
   ```powershell
   $env:QA_LOCAL_SUPABASE_URL = "<local-supabase-url-port-54321>"
   $env:QA_LOCAL_SERVICE_ROLE_KEY = "<local-supabase-service-role-key>"
   $env:QA_SYNTHETIC_DEFAULT_PASSWORD = "<synthetic-local-qa-password>"
   npm run qa:setup
   ```
   Seeds synthetic tenants `qa-synth-cbse` (*DronaIQ Synthetic QA Academy*) and `qa-synth-other` (*DronaIQ Cross-Tenant Isolation Academy*) plus all 12 `@synth.dronaiq.local` identities (7 standard roles + 5 specialist/isolation identities).
3. **Start Local Next.js App (pointed strictly at local Supabase):**
   ```powershell
   $env:NEXT_PUBLIC_SUPABASE_URL = "<local-supabase-url-port-54321>"
   $env:NEXT_PUBLIC_SUPABASE_ANON_KEY = "<local-supabase-anon-key>"
   $env:SUPABASE_SERVICE_ROLE_KEY = "<local-supabase-service-role-key>"
   npm run dev
   ```
4. **Execute Playwright Suites:**
   ```powershell
   $env:PLAYWRIGHT_BASE_URL = "<local-app-url-port-3000>"
   $env:QA_PRINCIPAL_EMAIL = "principal@synth.dronaiq.local"
   $env:QA_PRINCIPAL_PASSWORD = "<synthetic-local-qa-password>"
   npm run test:e2e:principal
   npm run test:e2e:security
   npm run test:e2e:workflows
   ```
5. **Teardown Synthetic Data:**
   ```powershell
   npm run qa:teardown
   ```
   Deletes only `qa-synth-*` tenants and `@synth.dronaiq.local` users from the verified local instance.

## 3. Current Host Infrastructure Blocker (`QA-ENV-003`)

Direct probe on this Windows workstation confirmed:
- `docker`: **NOT_FOUND**
- `supabase`: **NOT_FOUND**
- `psql`: **NOT_FOUND**
- `pg_ctl`: **NOT_FOUND**
- Local ports `3000`, `3001`, `5432`, `54321`, `54322`: **CLOSED**

Because no local Supabase/PostgreSQL runtime is installed on this host (and production DB/credentials and `.env.local` are strictly off-limits), live authenticated Playwright execution remains honestly **`BLOCKED`** until a local Docker + Supabase CLI stack (or an isolated non-production staging host allowlisted via `QA_ALLOWED_HOSTS`) is provisioned. No hardcoded frontend mocks are used to simulate backend success.
