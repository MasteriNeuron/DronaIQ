# DronaIQ 38-Module Browser QA Matrix

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Allowed Statuses:** `VERIFIED_FUNCTIONAL` | `FAILED` | `BLOCKED` | `PARTIALLY_VERIFIED` | `NOT_TESTED`  
**Current Summary:** `0 VERIFIED_FUNCTIONAL` · `0 PARTIALLY_VERIFIED` · `0 FAILED` · `11 BLOCKED` (Wave 0 + Wave 0.1 specs authored across `principal-e2e.spec.ts`, `core-workflows.spec.ts`, and `access-control.spec.ts`; awaiting live local/staging Next.js + PostgreSQL/Supabase runtime and synthetic identity provisioning) · `27 NOT_TESTED`
**Branch-to-QA Target Reference:** See `docs/DRONAIQ_PLAYWRIGHT_BRANCH_COMPATIBILITY.md` for exact module branch SHAs, compatible backend/integration targets, and disposable worktree protocol.

| Mod | Module Name | Wave 0 Spec Coverage | Desktop | Tablet | Mobile | Overall Status | Blocking / Next Requirement |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| M01 | Website & Digital Presence | `core-workflows.spec.ts` (public site + lead submission) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Blocked by `QA-ENV-001` / `QA-ENV-003` (no local app + PostgreSQL runtime) |
| M02 | Admissions & Enquiry CRM | `principal-e2e.spec.ts` + `core-workflows.spec.ts` (inquiry create + validation) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Blocked by `QA-ENV-001` / `QA-ENV-003` (needs live local/staging app + DB) |
| M03 | Student Information Management | `principal-e2e.spec.ts` (`/dashboard/people`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Blocked by `QA-ENV-001` / `QA-ENV-003` (needs live local/staging app + DB) |
| M04 | Parent & Guardian Management | Planned Wave 1 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs synthetic Parent & Admin accounts |
| M05 | Academic Management | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M06 | Curriculum & Lesson Planning | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M07 | Timetable & Substitution | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M08 | Attendance | `principal-e2e.spec.ts` (Command Centre exceptions) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Teacher/Principal |
| M09 | Examinations & Assessments | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M10 | Results & Report Cards | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M11 | Fees & Collections | `principal-e2e.spec.ts` (`/dashboard/fees`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal/Accountant |
| M12 | Finance & Accounting | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + Accountant identity |
| M13 | HR & Payroll | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M14 | Recruitment & Employee Lifecycle | Planned Wave 2 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 2 spec + staging server |
| M15 | Transport & Fleet | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M16 | Library | Cross-agent (`claude`, `PARTIALLY_IMPLEMENTED`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Cross-agent branch not merged into QA base |
| M17 | Inventory & Procurement | Cross-agent (`claude`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Cross-agent branch not merged into QA base |
| M18 | Communication | Cross-agent (`claude`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Cross-agent branch not merged into QA base |
| M19 | Parent & Student Portals | Planned Wave 1 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs synthetic Parent & Student accounts |
| M20 | Teacher Portal | Planned Wave 1 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs synthetic Teacher account |
| M21 | Reception & Visitor Management | Cross-agent (`claude`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Cross-agent branch not merged into QA base |
| M22 | Medical & Student Welfare | `access-control.spec.ts` (5-layer denial incl. Principal/Admin without duty + cross-tenant) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Spec authored; blocked by `QA-ENV-001` / `QA-ENV-002` / `QA-ENV-003` (disposable worktree + local DB) |
| M23 | Facilities & Maintenance | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M24 | Events & Activities | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M25 | Documents & Certificates | Cross-agent (`agent03`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Cross-agent branch not merged into QA base |
| M26 | Analytics & Reporting | Neon branch (not yet merged into `main`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs integrated staging candidate |
| M27 | Identity & Access Management | `principal-e2e.spec.ts` (`/dashboard/roles`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
| M28 | Multi-Campus & Trust | Neon branch (not yet merged into `main`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs integrated staging candidate |
| M29 | Workflow & Governance | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M30 | Integrations & External Services | Neon branch (not yet merged into `main`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs integrated staging candidate |
| M31 | Hostel & Boarding | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M32 | Cafeteria / Mess POS | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M33 | Alumni & Advancement | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M34 | Special Education & Safeguarding | `access-control.spec.ts` (5-layer denial incl. Principal/Admin without duty + safeguarding audit) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Spec authored; blocked by `QA-ENV-001` / `QA-ENV-002` / `QA-ENV-003` (disposable worktree + local DB) |
| M35 | Extended-Day & Clubs | `core-workflows.spec.ts` (idempotent/replayed checkout regression) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Spec authored; blocked by `QA-ENV-001` / `QA-ENV-002` / `QA-ENV-003` (disposable worktree + local DB) |
| M36 | IT Assets & Classroom Devices | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M37 | Accreditation & Compliance | `principal-e2e.spec.ts` (`/dashboard/compliance`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
| M38 | Campus Helpdesk & Service Desk | `principal-e2e.spec.ts` + `core-workflows.spec.ts` (ticket creation + persistence) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Blocked by `QA-ENV-001` / `QA-ENV-003` (needs live local/staging app + DB) |
