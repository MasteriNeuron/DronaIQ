# DronaIQ Playwright Authenticated Browser QA Strategy

**Branch:** `qa/playwright-authenticated-browser-qa-neon` (branched from `fix/def-shared-001-local-fonts` @ `f2d30f79`)  
**Tooling:** `@playwright/test` `1.66.1` (npm + `package-lock.json`), local Google Chrome (`channel: "chrome"`, configurable via `PW_BROWSER_CHANNEL`)  
**Date:** 2026-12-24  

## 1. Viewport Matrix

Every module and cross-module journey is executed across three Playwright projects in `playwright.config.ts`:

| Project | Viewport | Touch / Mobile | Key Responsive Checks |
| :--- | :--- | :--- | :--- |
| `desktop` | `1440 × 900` | No | Full left navigation sidebar, multi-column grids, zero horizontal overflow |
| `tablet` | `768 × 1024` | Yes | Stacked/2-column grids, readable tables, zero horizontal overflow |
| `mobile` | `390 × 844` | Yes (Pixel 7) | Mobile `ConsoleDock` replaces desktop sidebar, tap targets, zero horizontal overflow |

## 2. Synthetic Identity & Environment Safety Policy

- **Zero production credentials or student data:** All tests run exclusively against a local or non-production staging server (`PLAYWRIGHT_BASE_URL`, default `localhost:3000`).
- **No `.env.local` reading:** `e2e/fixtures/identities.ts` reads synthetic credentials strictly from explicit `QA_<ROLE>_EMAIL` / `QA_<ROLE>_PASSWORD` environment variables and refuses non-staging `@dronaiq.in` / `@dronaiq.com` addresses.
- **Required Synthetic Identities (isolated per role/duty):**
  1. `principal` (`QA_PRINCIPAL_EMAIL` / `QA_PRINCIPAL_PASSWORD`)
  2. `admin_staff` (`QA_ADMIN_STAFF_EMAIL` / `QA_ADMIN_STAFF_PASSWORD`)
  3. `accountant` (`QA_ACCOUNTANT_EMAIL` / `QA_ACCOUNTANT_PASSWORD`)
  4. `teacher` (`QA_TEACHER_EMAIL` / `QA_TEACHER_PASSWORD`)
  5. `parent` (`QA_PARENT_EMAIL` / `QA_PARENT_PASSWORD`)
  6. `student` (`QA_STUDENT_EMAIL` / `QA_STUDENT_PASSWORD`)
  7. `trustee` (`QA_TRUSTEE_EMAIL` / `QA_TRUSTEE_PASSWORD`)

## 3. Mandatory Per-Module Verification Criteria (All 38 Modules)

A module is promoted to `VERIFIED_FUNCTIONAL` **only** when live authenticated browser execution passes all 8 checks across `desktop`, `tablet`, and `mobile`:

1. Authenticated page access (200 OK, no unexpected redirect loop).
2. Role and permission enforcement (authorized succeeds; unauthorized denied — strictly enforced for **M22 Medical** and **M34 Special Education & Safeguarding** using synthetic data only).
3. Correct school/campus/tenant context (`[data-testid="tenant-name"]` / active campus badge).
4. Core business workflow mutation & persistence (not page-load-only).
5. Form validation and error states (client + server validation feedback).
6. Loading, empty, and failure states.
7. Responsive layout (`scrollWidth <= innerWidth + 1` across all 3 viewports).
8. Runtime cleanliness: zero `pageerror`, zero `console.error`, zero HTTP `5xx`, and zero external Google Fonts requests (verifying `DEF-SHARED-001` at runtime).

## 4. Phased Execution Plan

1. **Wave 0 (Implemented Now):** Playwright setup + `e2e/journeys/principal-e2e.spec.ts` (unauthenticated boundary, bad-credential validation, M22/M34 anonymous denial, authenticated Principal Command Centre + core console traversal + sign-out across Desktop/Tablet/Mobile).
2. **Wave 1 (High-Risk Security & Core ERP):** M22, M34, M27 (IAM), M28 (Multi-Campus), M03 (SIS), M08 (Attendance), M20 (Teacher Portal), M19 (Parent/Student Portals).
3. **Wave 2 (Academic & Financial Journeys):** M02 (Admissions → M03 Enrollment), M05–M07 (Academics/Curriculum/Timetable), M09–M10 (Exams → Results), M11–M14 (Fees → Finance, HR/Payroll, Recruitment).
4. **Wave 3 (Campus Operations, Integrations & Portals):** M01, M15, M23–M26, M29–M33, M35–M38 + Cross-Agent modules (`M16`, `M17`, `M18`, `M21`, `M25`) once integrated onto a shared staging candidate.
