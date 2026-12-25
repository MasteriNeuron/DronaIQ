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
- **Owner:** Shared Platform / Gemini Neon (isolated proposal written in `docs/PROPOSAL_DEF_SHARED_001_LOCAL_FONTS.md`; `app/layout.tsx` untouched)
- **Fix Commit:** Pending shared-file authorization
- **Regression Test:** Offline `next build` verification
- **Verification State:** **OPEN — PROPOSAL DOCUMENTED, AWAITING SHARED-FILE AUTHORIZATION**

### DEF-M34-001 (P0) — M34 Admin Pages Lacked Server-Side Auth & Contained 16 CSP Inline-Style Files
- **Module / Route:** M34 Special Education & Safeguarding — `app/admin/(console)/student-support/**` and `app/admin/(console)/safeguarding/**` (12 admin pages + 2 layouts + 2 portal pages)
- **User Role:** Unauthenticated user / non-duty staff (principal, admin, teacher)
- **Classification:** Confirmed page-level auth gap (52/52 M34 API routes already guarded; admin pages were client-only) + 144 inline `style={{...}}` CSP violations across 16 files.
- **Expected Result:** Every M34 admin route enforces server-side `requireAdmin("<exact-route>")` plus explicit M34 duty verification (`checkM34Duty` via `sp_my_duties_v1` + single-case `sg_case_get_v1` break-glass support), preserves zero implicit principal/admin/teacher access, keeps portal routes un-gated by `requireAdmin`, and has zero inline `style={` attributes.
- **Owner:** Gemini Neon (Frontend — Batch 1A)
- **Fix Commit:** `573d7e1ef611082acea8888654ebf9a4e2227bbb` on `feat/m34-special-education-safeguarding-frontend`
- **Regression Test:** `tests/m34-frontend-security-csp.test.ts` (10/10), `tests/m34-student-support-safeguarding-frontend.test.ts` (20/20), `tests/unit/admin-core.test.ts` (28/28), `tests/unit/support-safeguarding-m34.test.ts` (10/10), `tests/unit/site.test.ts` (43/43) — **111/111 PASS**, `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M03-001 (P2 — Reclassified from P0) — M03 Student Information CSP Inline Styles (Auth Already Protected Server-Side)
- **Module / Route:** M03 Student Information Management — 7 admin pages + layout on `feat/m3-student-information-frontend`
- **User Role:** Authenticated admin / teacher (assigned sections)
- **Classification:** **Protected by another server-side guard** — route-by-route inspection confirmed `layout.tsx` and all 7 `page.tsx` files already call `requireStudentModule("<exact-route>")` (`server-only`), which wraps `requireAdmin(path, "attendance.view")` + `canAs(...)` + `school_erp` entitlement check. Confirmed defect was 2 CSP inline-style violations (`StudentsUI.tsx:76`, `AllocationsBulkClient.tsx:297`).
- **Owner:** Gemini Neon (Frontend — Batch 1B); Note: Backend follow-up for `GET /students/[id]` campus-scoping remains with VS Code Claude (per S13 open item).
- **Fix Commit:** `54f84cf72625b606aaf6c7effa79d679663e7e11` on `feat/m3-student-information-frontend`
- **Regression Test:** `tests/m03-students-security-csp.test.ts` (2/2), `tests/unit/site.test.ts` (43/43) — **45/45 PASS**, `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M27-001 (P1) — M27 Identity & Access Management Frontend Console Missing
- **Module / Route:** M27 Identity & Access Management — `app/admin/(console)/iam/**` (layout + 7 pages mapping all **20/20** verified `/api/v1/iam/**` routes)
- **User Role:** School Administrator / Principal / Staff / Security Auditor
- **Fix Summary:** Built complete Midnight Navy/Gold server-guarded IAM console (`Overview`, `Identity Directory`, `Member Access Detail`, `Roles & Temporary Grants`, `Access Requests`, `Access Reviews`, `Policy/MFA & Audit`) with zero inline styles, self-action and maker-checker guards, M34/M22 isolation notice, and formula-safe CSV audit export.
- **Owner:** Gemini Neon (Frontend — Phase 2)
- **Fix Commit:** `83ebce5d0da446fb13301ae27bf70402e144fe4b` on `feat/m27-identity-access-frontend-neon`
- **Regression Test:** `tests/m27-iam-frontend.test.ts` (**7/7 PASS**), `tsc=0`, `eslint --max-warnings 0 = 0`, `git diff --check = 0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M28-001 (P1) — M28 Multi-Campus & Trust Frontend Console Missing
- **Module / Route:** M28 Multi-Campus & Trust — `app/admin/(console)/multicampus/**` (layout + 6 pages + server actions)
- **User Role:** Trust Member / School-Wide Principal / Campus-Scoped Manager
- **Fix Summary:** Built complete server-guarded Multi-Campus & Trust console calling `createMulticampusService` / `createTrustService` directly with `tenantId` and `userId` derived from `requireAdmin(...)`, hardened all raw UUID Server Action inputs with `validUuid`, gated `legacyCodes`, and verified direct Server Action invocation on real PostgreSQL (PGlite).
- **Owner:** Gemini Neon (Frontend)
- **Fix Commit:** `2679f43e851b979c3867afc2199c6b0048715633` (parent `4dbc4ff0`) on `feat/m28-multicampus-frontend-neon`
- **Regression Test:** `tests/m28-multicampus-frontend.test.ts` (9/9) + `tests/m28-multicampus-server-actions.test.ts` (7/7 PGlite) = **16/16 PASS**, `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT/PGLITE-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M28-SEC-001 (P1) — `campus_legacy_code_audit_v1` Lacks `p_actor` Parameter Under Service-Role Access
- **Module / Route:** M28 Multi-Campus — `lib/modules/multicampus/service.ts:53` & `app/admin/(console)/multicampus/campuses/page.tsx`
- **User Role:** Campus-scoped principal / non-principal admin / unresolved-campus member
- **Fix Summary:** Frontend gated `mc.legacyCodes(tenantCtx)` strictly behind `access !== null && isSchoolWide(access) && ctx.role === "principal"` in `2679f43e`. **Backend Handoff (Claude Code):** Add server-side `p_actor` capability & school-wide scope enforcement inside `campus_legacy_code_audit_v1` in PostgreSQL.
- **Owner:** Gemini Neon (Frontend — Fixed) / Claude Code (Backend — Handoff Open)
- **Fix Commit:** `2679f43e851b979c3867afc2199c6b0048715633` on `feat/m28-multicampus-frontend-neon`
- **Verification State:** **FRONTEND MITIGATED; BACKEND DEFENSE-IN-DEPTH HANDOFF OPEN**

### DEF-M26-001 (P1) — M26 Analytics & Reporting Frontend Console Missing
- **Module / Route:** M26 Analytics & Reporting — `app/admin/(console)/analytics/**` (layout + 5 pages mapping all **17/17** `/api/v1/reports/**` & `/api/v1/mis/**` routes)
- **Fix Summary:** Built CSP-safe, server-guarded (`requireAdmin`) Analytics & Reporting console with campus-scoped dashboard, MIS summaries, catalog runner, CSV/XLSX export, saved reports, schedules, run history, audit log, and explicit `withheld` suppression badges (zero M22/M34 student PII).
- **Owner:** Gemini Neon (Frontend)
- **Fix Commit:** `a8425b3e668b5548c33ce0641bdfd0928d2c728c` on `feat/m26-analytics-frontend-neon`
- **Regression Test:** `tests/m26-analytics-frontend.test.ts` (**6/6 PASS**), `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M30-001 (P1) — M30 Integrations & External Services Frontend Console Missing
- **Module / Route:** M30 Integrations & External Services — `app/admin/(console)/integrations/**` (layout + 5 pages mapping all **29/29** `/api/v1/integrations/**` routes)
- **Fix Summary:** Built CSP-safe, server-guarded (`requireAdmin`) Integrations console covering health, usage, provider catalogue, connections, write-only credentials (`type="password"` + immediate clear + `redactSecrets()` UI sanitizer), webhooks/deliveries, sync jobs, mapping preview, incidents, and audit events.
- **Owner:** Gemini Neon (Frontend)
- **Fix Commit:** `3598166418559285fd9b9f0a9d80546e867985fe` on `feat/m30-integrations-frontend-neon`
- **Regression Test:** `tests/m30-integrations-frontend.test.ts` (**5/5 PASS**), `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M22-001 (P1) — M22 Medical & Welfare CSP Inline Styles (10 Files) & S2 Safeguarding UI Alignment
- **Module / Route:** M22 Medical & Student Welfare (`dronaiq-m22-frontend` — 8 admin TSX + 2 portal TSX files)
- **User Role:** School Nurse / Welfare Counsellor / Principal / Parent / Teacher
- **Fix Summary:** Removed all 167 inline `style={{...}}` attributes across 10 files (130 admin + 37 parent/teacher portal) into CSP-safe CSS classes in `medical.css`, and updated `WelfareConsole.tsx` S2 boundary copy to clarify leadership sees metadata only for counselling and formal safeguarding investigations belong exclusively to M34 (`/admin/safeguarding`).
- **Owner:** Gemini Neon (Frontend — Batch 1C)
- **Fix Commit:** `38628eb42e65c8cefc7d5a1ae9180c3b5b61f60f` on `feat/m22-medical-welfare-frontend`
- **Regression Test:** `tests/m22-medical-security-csp.test.ts` (3/3), `tests/unit/site.test.ts` (43/43) — **46/46 PASS**, `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M08-001 (P2) — M08 Attendance CSP Inline Width Style
- **Module / Route:** M08 Attendance (`dronaiq-m08-frontend` — `AttendanceDashboardConsole.tsx:368`)
- **Fix Summary:** Replaced inline `style={{ width: ... }}` bar with semantic `<progress>` element and added server-side auth + CSP unit tests.
- **Owner:** Gemini Neon (Frontend — Batch 1D)
- **Fix Commit:** `b2d76e9016c10d488c74d6263bfbf21a13af03a6` on `feat/m08-attendance-frontend`
- **Regression Test:** `tests/m08-attendance-security-csp.test.ts` (2/2), `tests/unit/site.test.ts` (43/43) — **45/45 PASS**, `tsc=0`, `eslint=0`, `git diff --check=0`.
- **Verification State:** **FIXED & UNIT-VERIFIED** (Browser QA pending; remote push awaiting authenticated terminal)

### DEF-M20-001 (P2) — Baseline ESLint Error in `app/portal/teacher/student-details/page.tsx`
- **Module / Route:** M20 Teacher Portal — `app/portal/teacher/student-details/page.tsx:17`
- **Fix Summary:** Replaced raw `<a href="/portal/teacher">` with `next/link` `<Link href="/portal/teacher">` on `feat/frontend-assurance-program-neon` without modifying other agents' worktrees.
- **Owner:** Gemini Neon (Frontend — Batch 1E)
- **Fix Commit:** `b53e92d258faa01bec5cce122f3e2831eb3f8630` on `feat/frontend-assurance-program-neon`
- **Regression Test:** `eslint --max-warnings 0 app/portal/teacher/student-details/page.tsx` — **0 errors, 0 warnings**.
- **Verification State:** **FIXED & LINT-VERIFIED**

### DEF-BATCH4-5-001 (P0) — Confirmed Server-Side Auth & CSP Gaps on M15, M36, M37, M38 (and Layout-Only Auth on M23, M24, M29, M31, M32, M33)
- **Module / Route:** M15 (6 pages), M36 (11 pages), M37 (11/12 pages), M38 (11 pages) — plus per-route `requireAdmin` + CSP inline styles on M23, M24, M29, M31, M32, M33 (M26 & M30 frontends now implemented locally).
- **User Role:** Unauthenticated user / unauthorised staff
- **Reproduction Steps:** Verified by `deep_auth_check.mjs` across all 38 module worktrees.
- **Expected Result:** Every admin console route enforces server-side `requireAdmin("<exact-route>")` + module duty check and zero inline styles.
- **Actual Result:** Confirmed `"use client"` admin pages without server auth on M15, M36, M37, M38; inline `style={` across 20 remaining modules.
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

---

## Phase 8 Batch 2–5 Remediation Closure Log (2026-12-24)

All remaining Neon-owned P0 page-level auth gaps (`M36`, `M37`, `M38`), per-route `requireAdmin` hardening (`M15`, `M23`, `M24`, `M29`, `M31`, `M32`, `M33`), and strict-CSP inline `style={` violations across Batches 2–5 are **FIXED & UNIT-VERIFIED** locally (`eslint --max-warnings 0`, `tsc --noEmit`, `tests/unit/site.test.ts` 43/43 PASS, `git diff --check=0`; Browser QA pending):

| Batch | Module | Branch | Verified Commit SHA | Auth & CSP Remediation Summary |
| --- | --- | --- | --- | --- |
| Batch 2 | **M02** | `feat/m02-admissions-frontend` | `9874300e3a35efe388fe3525cdf778e44c36f6b5` | 5/5 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 2 | **M05** | `feat/m05-academic-frontend` | `50ebfe13e1c0828716d6b6e5322751f50617da9f` | 6/6 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 2 | **M06** | `feat/m06-curriculum-frontend` | `46e096371f3d000dcd9900c7e88050edc2ccf3e5` | 4/4 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 2 | **M07** | `feat/m07-timetable-frontend` | `7ef7f618cb7b5c1233e9fcdfb7eadad7ffa5a9e5` | 4/4 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 2 | **M09** | `feat/m09-examinations-frontend` | `f6fead02944ecc10b8d01af61fed51abb659aa32` | Already clean (5/5 `requireAdmin`, 0 `style={`); verified 43/43 PASS |
| Batch 2 | **M10** | `feat/m10-results-frontend` | `3a8a58e7b3fcc42ad9883ddea2589d647ee24595` | 5/5 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 3 | **M11** | `feat/m11-fees-frontend` | `dd82abbbc9f9d9812efc97bdcaf3847609d18989` | 4/4 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 3 | **M12** | `feat/m12-finance-frontend` | `50fd7b339f983ff718a6fbbe2f9133d8f2d8c517` | 5/5 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 3 | **M13** | `feat/m13-hr-payroll-frontend` | `c1cd6c5b4a329a7cbe2e9f80cd819f49d58dfbd7` | 6/6 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 3 | **M14** | `feat/m14-recruitment-frontend` | `ee771195af10783344259e1401a3f21c89b40917` | 6/6 `requireAdmin` verified; CSP inline styles eliminated |
| Batch 4 | **M15** | `feat/m15-transport-frontend` | `ca6e2a5ec9086347f7e22af960c53edd2545aedd` | Layout + 6/6 per-route `requireAdmin`; 73 inline styles & meters replaced with SVG/Tailwind |
| Batch 4 | **M23** | `feat/m23-facilities-frontend` | `456fc751c365cc40baf4270166efaf17bd50abab` | Layout + 8/8 per-route `requireAdmin`; 168 inline styles extracted to `facilities.css` & SVG |
| Batch 4 | **M24** | `feat/m24-events-activities-frontend` | `95aee6bbaf1b55e7057aa681fc4c516d9d65af3b` | Layout + 7/7 per-route `requireAdmin`; 135 inline styles extracted to `events.css` & SVG |
| Batch 4 | **M31** | `feat/m31-hostel-boarding-frontend` | `77c77018ae21eed9ab679dbbca4758e2bc1734b0` | Layout + 9/9 per-route `requireAdmin`; inline styles extracted to `hostel.css` & SVG |
| Batch 4 | **M32** | `feat/m32-cafeteria-mess-pos-frontend` | `d9e949637142474c4f8c82d37229bafaa6b42b66` | Layout + 10/10 per-route `requireAdmin`; 3 inline styles eliminated |
| Batch 4 | **M36** | `feat/m36-it-assets-classroom-devices-frontend` | `1ce0302e3abd31b1bf51f19fe4e0eb8f424ea297` | **P0 FIXED:** Layout + 11/11 client pages split to Server `requireAdmin` + `PageClient.tsx`; 94 inline styles eliminated |
| Batch 4 | **M38** | `feat/m38-campus-helpdesk-service-desk-frontend` | `c53cae808f5100cf50130fb9de25a9f3d850205d` | **P0 FIXED:** Layout + 11/11 admin pages split to Server `requireAdmin` + `PageClient.tsx`; admin + `/portal/helpdesk` inline styles eliminated |
| Batch 5 | **M01** | `feat/m01-website-frontend` | `8a75cda251ea32006527d853c1e11220775e3417` | 8/8 `requireAdmin` verified; 4 analytics chart inline styles replaced with SVG & `<progress>` |
| Batch 5 | **M29** | `feat/m29-workflow-governance-frontend` | `0a43d8498c64cab4a23a6ef23d18f525c757fe56` | Layout + 8/8 per-route `requireAdmin`; inline styles extracted to `workflows.css` |
| Batch 5 | **M33** | `feat/m33-alumni-advancement-frontend` | `ea19f6b681dfd699edfef060837112b239c97905` | Layout + 11/11 per-route `requireAdmin`; KPI inline style eliminated |
| Batch 5 | **M37** | `feat/m37-accreditation-compliance-frontend` | `20aa17c8e16c1e70b1faa4409908d5b745f87a61` | **P0 FIXED:** Layout + 12/12 pages guarded (11 client subpages split to Server `requireAdmin` + `PageClient.tsx`); 23 inline styles eliminated |

### Remaining Open Defects (Honest Staging Blockers)
1. **`DEF-SHARED-001` (P1):** Offline `next build` blocked by 6 `next/font/google` imports in shared `app/layout.tsx` (17 local `.woff2` files already in `app/fonts/`; isolated proposal in `docs/PROPOSAL_DEF_SHARED_001_LOCAL_FONTS.md`, untouched pending shared-file authorization).
2. **`DEF-M28-SEC-001` (P1 — Backend Handoff):** Frontend already gates `legacyCodes` to school-wide principals (`2679f43e`); backend RPC `campus_legacy_code_audit_v1` defense-in-depth `p_actor` check handed off to Claude Code.
3. **`DEF-QA-ENV-001` (P1 — Browser QA Blocker):** `playwright` / `@playwright/test` absent from `node_modules` and `.env.local` sandbox-blocked; live authenticated Desktop/Tablet/Mobile browser QA remains outstanding across all 38 modules.
