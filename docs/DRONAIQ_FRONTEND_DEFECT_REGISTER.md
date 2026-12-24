# DronaIQ — Frontend Defect Register

- **Assurance Branch:** `feat/frontend-assurance-program-neon`
- **Last Updated:** 2026-12-24
- **Severity Scale:**
  - **P0:** Critical security, authentication bypass, student data exposure, safeguarding or custody vulnerability.
  - **P1:** Broken core workflow, failed persistence, incorrect permission behaviour, or serious integration failure.
  - **P2:** Important usability, responsive, report, or error-handling defect.
  - **P3:** Visual refinement and minor polish.

---

## Active & Resolved Defects

### DEF-M35-001 (P0) — M35 Admin Pages Lacked Server-Side `requireAdmin` and Duty Gate + CSP Inline Styles
- **Module / Route:** M35 Extended Day & Clubs — `app/admin/(console)/extended-day/**/page.tsx` (12 routes) & `app/portal/extended-day/page.tsx`
- **User Role:** Unauthenticated user / non-duty staff (principal, admin, teacher)
- **Reproduction Steps:** Navigate directly to any of the 12 M35 admin console routes or run `vitest run tests/unit/admin-core.test.ts tests/unit/site.test.ts`.
- **Expected Result:** Every admin route enforces server-side `requireAdmin("<exact-route>")` plus explicit M35 duty verification (`ext_my_access_v1`), portal route stays on portal auth, and zero JSX `style={...}` attributes exist under strict CSP.
- **Actual Result:** Baseline M35 admin pages were `"use client"` with no `requireAdmin` and 50+ inline `style={` attributes across 14 files.
- **Root Cause:** Client-only pages and inline JSX styles introduced during initial M35 build.
- **Owner:** Gemini Neon (Frontend)
- **Fix Commit:** `68419cbe2bc1c5d5b248bca7b47d0e8d08f0c4a0` on `feat/m35-extended-day-clubs-neon`
- **Regression Test:** `tests/m35-extended-day-security-csp.test.ts`, `tests/unit/admin-core.test.ts` (28/28), `tests/unit/site.test.ts` (43/43)
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M35-002 (P0) — M35 S15 Replayed Checkout Treated HTTP 201 as Fresh Child Handover
- **Module / Route:** M35 Extended Day & Clubs — `/admin/extended-day/check-in-out` (`CheckInOutClient.tsx`, `_lib/api.ts`)
- **User Role:** Extended-day supervisor / coordinator / reception pickup operator
- **Reproduction Steps:** Check out a student who was already checked out earlier in the session (including via a different or restricted guardian). `ext_checkout_v1` returns HTTP 201 with a bare `ExtAttendanceRow` (no `pickup_event`).
- **Expected Result:** UI inspects the response body via `classifyCheckoutOutcome(res)`, clearly states no new handover occurred, never attributes the earlier release to the second caller, and directs staff to the immutable Pickup Events log.
- **Actual Result:** `CheckInOutClient.tsx:145` unconditionally accessed `res.pickup_event.picked_up_by_name`, throwing a runtime `TypeError` on replay and equating HTTP 201 with a fresh collection.
- **Root Cause:** Client assumed every HTTP 201 checkout response contained `{ attendance, pickup_event }`.
- **Owner:** Gemini Neon (Frontend)
- **Fix Commit:** `9b06483649dd861d12fe5b905a6744bf97086c0d` on `feat/m35-extended-day-clubs-neon`
- **Regression Test:** `tests/m35-extended-day-security-csp.test.ts` (4 S15 tests: fresh handover, bare 201 replay, missing event / malformed payload, source guard)
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-SHARED-001 (P1) — Offline Production Build Blocked by `next/font/google` in Shared `app/layout.tsx`
- **Module / Route:** Shared Root Layout — `app/layout.tsx` (lines 4, 45–50)
- **User Role:** Build / CI / Staging release pipeline
- **Reproduction Steps:** Run `next build --webpack` in an offline or restricted-egress build environment.
- **Expected Result:** Production build completes offline using self-hosted `.woff2` font files in `app/fonts/` without external requests to `fonts.googleapis.com` and without weakening CSP.
- **Actual Result:** Build hangs/fails with `Error: getaddrinfo ENOTFOUND fonts.googleapis.com` while fetching 6 optional school-website fonts (`Baloo_2`, `DM_Serif_Display`, `Montserrat`, `Outfit`, `Plus_Jakarta_Sans`, `Space_Grotesk`). Core app fonts (`Inter`, `Manrope`, `Poppins`, `Cormorant`, `Fraunces`, `NotoSansDevanagari`, `NotoSerifDevanagari`) already load locally from `app/fonts/*.woff2`.
- **Root Cause:** Six optional school-website fonts remain imported from `next/font/google` instead of `next/font/local`.
- **Owner:** Shared Platform / Gemini Neon (requires authorization to modify shared `app/layout.tsx` and bundle licensed `.woff2` files in `app/fonts/`)
- **Fix Commit:** Pending shared-file authorization
- **Regression Test:** Offline `next build` verification
- **Verification State:** **OPEN — AWAITING SHARED-FILE AUTHORIZATION**

### DEF-M34-001 (P0) — M34 Admin Pages Lack Server-Side Auth & Contain 16 CSP Inline-Style Files
- **Module / Route:** M34 Special Education & Safeguarding — `app/admin/(console)/student-support/**` and `app/admin/(console)/safeguarding/**` (12 admin pages + 2 portal pages)
- **User Role:** Unauthenticated user / non-duty staff (principal, admin, teacher)
- **Reproduction Steps:** Inspect `dronaiq-m34-frontend` (`f2e83cf6`): all 12 admin `page.tsx` files are `"use client"` with `layoutHasAuth=false`, and 16 `.tsx` files contain inline `style={`.
- **Expected Result:** Every M34 admin route enforces server-side `requireAdmin("<exact-route>")` plus M34 duty/case authorization, keeps safeguarding isolated from general student support, and has zero inline `style={` attributes.
- **Actual Result:** Client-only admin pages without server-side `requireAdmin` and 16 files violating strict CSP.
- **Root Cause:** Client-component page pattern and inline JSX styling during M34 build.
- **Owner:** Gemini Neon (Frontend — Batch 1)
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** Pending (Batch 1)
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-M03-001 (P0) — M03 Student Information Admin Pages Missing `requireAdmin` & CSP Inline Styles
- **Module / Route:** M03 Student Information Management — 7 admin pages on `feat/m3-student-information-frontend` (`89f56db9`)
- **User Role:** Unauthenticated user / campus-scoped principal
- **Reproduction Steps:** Audit `dronaiq-m03-frontend` admin `page.tsx` files: 0/7 contain `requireAdmin("<exact-route>")`, `layoutHasAuth=false`, 2 files contain inline `style={`.
- **Expected Result:** Server-side `requireAdmin("<exact-route>")` on all 7 pages, zero inline styles, and campus-scoped student list/export alignment with backend S13 (`sis_list_students_scoped_v1`).
- **Actual Result:** Missing per-route `requireAdmin` and 2 CSP inline-style violations.
- **Root Cause:** Earlier M3 implementation predated `admin-core` guard enforcement.
- **Owner:** Gemini Neon (Frontend — Batch 1); Note: Backend follow-up for `GET /students/[id]` campus-scoping remains with VS Code Claude (per S13 open item).
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** Pending (Batch 1)
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-M27-001 (P1) — M27 Identity & Access Management Frontend Console Missing
- **Module / Route:** M27 Identity & Access Management — `/admin/iam/**` (21 backend API routes exist on `feat/m27-identity-access-claude` @ `eb5e72c8`; only legacy `/admin/roles` exists)
- **User Role:** School Administrator / Super Admin / Security Auditor
- **Reproduction Steps:** Inspect `dronaiq-m27-claude` and `dronaiq-frontend-assurance-neon`: 0 M27 IAM console pages exist.
- **Expected Result:** Full server-guarded, zero-inline-style IAM console covering Members, Role Assignments, Temporary Grants, MFA Policy, Active Sessions, and IAM Audit Log against real `/api/v1/iam/**` contracts.
- **Actual Result:** No M27 frontend exists.
- **Root Cause:** Backend-only delivery on M27 branch.
- **Owner:** Gemini Neon (Frontend — Batch 1)
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** Pending (Batch 1)
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-M28-001 (P1) — M28 Multi-Campus & Trust Frontend Console Missing
- **Module / Route:** M28 Multi-Campus & Trust — `/admin/campuses/**` (27 backend API routes exist on `feat/m28-multicampus-claude` @ `fa3bad02`)
- **User Role:** Trust Administrator / Principal / Campus Manager
- **Reproduction Steps:** Inspect `dronaiq-m28-claude` and `dronaiq-frontend-assurance-neon`: 0 M28 Multi-Campus console pages exist.
- **Expected Result:** Full server-guarded, zero-inline-style Multi-Campus & Trust console covering Campuses, Campus Scope Assignments, Cross-Campus Transfers/Overview, and Trust Governance against real `/api/v1/campuses/**` and `/api/v1/trust/**` contracts.
- **Actual Result:** No M28 frontend exists.
- **Root Cause:** Backend-only delivery on M28 branch.
- **Owner:** Gemini Neon (Frontend — Batch 1)
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** Pending (Batch 1)
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-M22-001 (P1) — M22 Medical & Welfare CSP Inline Styles (10 Files) & S2 Safeguarding UI Alignment
- **Module / Route:** M22 Medical & Student Welfare (`dronaiq-m22-frontend` @ `3d5473ae`)
- **User Role:** School Nurse / Welfare Counsellor / Principal
- **Reproduction Steps:** Scan `dronaiq-m22-frontend` for inline styles (10 files) and verify UI does not offer creation of new M22 safeguarding cases/referrals (now rejected with PostgreSQL `22023` per S2).
- **Expected Result:** Zero inline styles; clear UI guidance that safeguarding belongs exclusively to M34.
- **Actual Result:** 10 `.tsx` files use inline `style={`; S2 refusal handling needs verification.
- **Root Cause:** Pre-S2 M22 frontend build.
- **Owner:** Gemini Neon (Frontend — Batch 1)
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** Pending (Batch 1)
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-M20-001 (P2) — Baseline ESLint Error in `app/portal/teacher/student-details/page.tsx`
- **Module / Route:** M20 Teacher Portal — `app/portal/teacher/student-details/page.tsx`
- **User Role:** Teacher
- **Reproduction Steps:** Run repository-wide ESLint on `integration/dronaiq-platform-hardening-claude` (reported in `DRONAIQ_INTEGRATION_TEST_RESULTS.md`).
- **Expected Result:** Zero ESLint errors and zero warnings.
- **Actual Result:** 1 ESLint error present in `app/portal/teacher/student-details/page.tsx`.
- **Root Cause:** Pre-existing lint defect carried from `main`.
- **Owner:** Gemini Neon (Frontend — Batch 1)
- **Fix Commit:** Pending (Batch 1)
- **Regression Test:** `eslint --max-warnings 0`
- **Verification State:** **OPEN — SCHEDULED BATCH 1**

### DEF-BATCH4-5-001 (P0) — Confirmed Server-Side Auth & CSP Gaps on M15, M36, M37, M38 (and Layout-Only Auth on M23, M24, M29, M31, M32, M33)
- **Module / Route:** M15 (6 pages), M36 (11 pages), M37 (11/12 pages), M38 (11 pages) — plus per-route `requireAdmin` + CSP inline styles on M23, M24, M29, M31, M32, M33, and missing frontends on M26 & M30.
- **User Role:** Unauthenticated user / unauthorised staff
- **Reproduction Steps:** Verified by `deep_auth_check.mjs` across all 38 module worktrees.
- **Expected Result:** Every admin console route enforces server-side `requireAdmin("<exact-route>")` + module duty check and zero inline styles; M26 and M30 have complete frontend consoles.
- **Actual Result:** Confirmed `"use client"` admin pages without server auth on M15, M36, M37, M38; inline `style={` across 24 modules; missing frontends on M26 and M30.
- **Root Cause:** Module branches built prior to unified `admin-core` and strict CSP audit.
- **Owner:** Gemini Neon (Frontend — Batches 2–5)
- **Fix Commit:** Pending (Batches 2–5)
- **Regression Test:** Per-module security & CSP regression suites + `admin-core.test.ts` + `site.test.ts`
- **Verification State:** **OPEN — SCHEDULED BATCHES 2–5**

---

## Backend-Owner Dependencies (Assigned to VS Code Claude)
1. **M35 ↔ M11 Billing Contract (`MISSING_CONTRACT`)**: M11 exposes no invoice table; M35 UI must never claim `paid_confirmed` or `refund_completed`.
2. **M33 ↔ M24 RSVP & M33 ↔ M18 Consent (`MISSING_CONTRACT`)**: M33 UI must keep RSVP/consent boundaries explicit and never simulate M18 delivery.
3. **M03 Student Detail & Guardian Reads Campus Scoping (S13 Follow-Up)**: `GET /students/[id]`, guardian lists, and enrolment reads remain school-level on the backend.
4. **External Providers (`BLOCKED_EXTERNAL_DEPENDENCY`)**: SMS/DLT, email, WhatsApp, payment gateway, MDM, e-signature, and Supabase Storage remain mocked/unverified in local/staging test environments.
