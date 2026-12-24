# DronaIQ — Frontend Quality, Design System & Performance Report

- **Assurance Branch:** `feat/frontend-assurance-program-neon`
- **Last Updated:** 2026-12-24

## 1. DronaIQ Permanent Design System Audit
- **Brand Tokens:** Midnight Navy (`#10243D`), Deep Navy (`#0A2142`), Antique Gold (`#D2A64A`), Warm White (`#FAFBFD`), plus semantic success/warning/danger/info states.
- **Typography & Shared Offline Build Blocker (`DEF-SHARED-001`):**
  - `Inter.woff2`, `Manrope.woff2`, `Poppins-*.woff2`, `Cormorant-*.woff2`, `Fraunces.woff2`, `NotoSansDevanagari-*.woff2`, and `NotoSerifDevanagari-*.woff2` (17 files) are **already self-hosted** in `app/fonts/` via `next/font/local`.
  - Shared `app/layout.tsx` (lines 4 & 45–50) still imports 6 optional school-website fonts (`Baloo_2`, `DM_Serif_Display`, `Montserrat`, `Outfit`, `Plus_Jakarta_Sans`, `Space_Grotesk`) from `next/font/google`, causing offline `next build` to fail (`getaddrinfo ENOTFOUND fonts.googleapis.com`).
  - **Isolated Proposal (Awaiting Shared-File Authorization):** Bundle licensed self-hosted `.woff2` assets for those 6 families in `app/fonts/` (or map them to local fallbacks in `app/layout.tsx` via `next/font/local`) without weakening CSP or adding external runtime font links. `app/layout.tsx` has **not** been modified.
- **CSP Hygiene:**
  - Strict CSP forbids `unsafe-inline` for styles (`tests/unit/site.test.ts` enforces zero `\sstyle=\{` across `app/` and `components/`).
  - **M35 Extended Day & Clubs (`68419cbe`, `9b064836`):** Remediated from 14 violating files → **0 inline styles**, 43/43 `site.test.ts` PASS.
  - **Remaining 24 modules** with inline `style={` are scheduled for systematic CSS-class remediation across Batches 1–5.

## 2. Evidence Distinction & Verification Matrix (Measured — 2026-12-24)
| Scope | Evidence Type | Command / Suite | Result |
| --- | --- | --- | --- |
| **M35 (`feat/m35-extended-day-clubs-neon` @ `9b064836`)** | Static Typecheck | `tsc --noEmit` | **PASS** (0 errors) |
| **M35 (`9b064836`)** | Lint | `eslint --max-warnings 0` (M35 frontend & test files) | **PASS** (0 errors, 0 warnings) |
| **M35 (`9b064836`)** | Unit & Security Guards | `vitest run` (`admin-core`, `site`, `extended-day-m35`, `m35-extended-day-security-csp`) | **88/88 PASS** (plus 481/481 `migrations-guard` on `68419cbe`) |
| **M35 (`9b064836`)** | Diff Hygiene | `git diff --check` | **PASS** (0 issues) |
| **M35 (`9b064836`)** | Production Build | `next build --webpack` (offline sandbox) | **BLOCKED** by `DEF-SHARED-001` (`ENOTFOUND fonts.googleapis.com`) |
| **M35 (`9b064836`)** | Live Browser QA | Desktop / Tablet / Mobile authenticated browser run | **NOT RUN** (outstanding) |
| **Integration Line (`4bbab270`)** | Real PostgreSQL 17 Suites | Backend `*.pg.test.ts` (reported in `DRONAIQ_INTEGRATION_TEST_RESULTS.md`) | **194/194 PASS** (backend DB layer only; not browser QA) |
| **Integration Line (`4bbab270`)** | Whole-Repo ESLint | Reported in `DRONAIQ_INTEGRATION_TEST_RESULTS.md` | **FAIL** — 1 baseline error in `app/portal/teacher/student-details/page.tsx` (`DEF-M20-001`), 17 pre-existing warnings |

## 3. Performance & Reliability Baseline
- **Measured Browser Performance:** Not yet captured (pending authenticated browser QA harness).
- **Static Reliability Checks Performed:**
  - Verified M35 `CheckInOutClient.tsx` guards against duplicate submissions (`processing` check), classifies S15 replay responses safely via `classifyCheckoutOutcome`, and refreshes session state after mutations.
  - Verified M4 `ContactChangeVerifySection.tsx` guards against duplicate verification submits (`verifyingId`), validates 6-digit code format, inspects `res.verified` / `res.reason` / `attempts_left`, and reloads authoritative server state.
  - Batch 1–5 targets: audit duplicate `useEffect` fetches, add search debouncing on large tables (M3 students, M11 fees, M38 tickets), and verify pagination totals match backend campus-scoped counts.
