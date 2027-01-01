# DronaIQ Playwright Branch-to-QA-Target Compatibility Matrix

**QA Harness Branch:** `qa/playwright-authenticated-browser-qa-neon` (branched from `fix/def-shared-001-local-fonts` @ `f2d30f79`)  
**Approved Backend Integration Candidate:** `origin/integration/dronaiq-backend-trial-candidate-1-1` @ `92631eab`  
**Date:** 2026-12-25  

> **QA Target Integrity Rule:** `qa/playwright-authenticated-browser-qa-neon` originates from `main` + `DEF-SHARED-001` (`f2d30f79`) and does **not** contain the 31 isolated frontend feature branches. Feature branches are **never** merged into the QA branch to make tests pass. Individual module branches are tested in disposable detached worktrees (`git worktree add --detach ...`) with `DEF-SHARED-001` (`f2d30f79`) and the Playwright harness executed externally against that local server. Cross-module journeys require an explicitly approved integration candidate with documented SHAs.

## 1. Disposable Worktree Execution Protocol

```powershell
# Example: test an individual module branch (e.g., M35) without merging into the QA branch
git worktree add --detach C:\Users\Hello\Downloads\dronaiq-qa-target-m35 origin/feat/m35-extended-day-clubs-neon
# Start local Next.js server from C:\Users\Hello\Downloads\dronaiq-qa-target-m35 on http://localhost:3000
# Run Playwright from C:\Users\Hello\Downloads\dronaiq-playwright-qa-neon with PLAYWRIGHT_BASE_URL=http://localhost:3000
# Clean up disposable checkout afterward:
git worktree remove --force C:\Users\Hello\Downloads\dronaiq-qa-target-m35
```

## 2. Complete 38-Module Branch-to-QA-Target Matrix (Live-Verified SHAs)

| Mod | Module Name | Frontend Branch & Verified SHA | Compatible Backend / Integration Target | Required Migrations & Env Deps | Playwright Suite | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| M01 | Website & Digital Presence | `feat/m01-website-frontend` @ `8a75cda2` | `feat/m1-website-backend` @ `dfc9a2f9` / `main` | Core site/design migrations; local Supabase | `core-workflows.spec.ts` | **BLOCKED** |
| M02 | Admissions & Enquiry CRM | `feat/m02-admissions-frontend` @ `9874300e` | `feat/m02-admissions-crm-claude` @ `bbac61ca` / Cand. 1.1 (`92631eab`) | Admissions CRM migrations; local Supabase + Principal | `principal-e2e.spec.ts`, `core-workflows.spec.ts` | **BLOCKED** |
| M03 | Student Information Management | `feat/m3-student-information-frontend` @ `54f84cf7` | Cand. 1.1 (`92631eab`) / `main` | SIS + student intake migrations; local Supabase | `principal-e2e.spec.ts` | **BLOCKED** |
| M04 | Parent & Guardian Management | `feat/m04-parent-guardian-frontend` @ `6087b18c` (+ `feat/m04-contact-change-frontend` @ `6a3fb7df`) | `feat/m04-parent-guardian-agent02` @ `d0a1204c` | Guardian relationship migrations; Parent + Admin | Planned Wave 1 | **NOT_TESTED** |
| M05 | Academic Management | `feat/m05-academic-frontend` @ `50ebfe13` | Cand. 1.1 (`92631eab`) | Academics schema; Principal + Teacher | Planned Wave 2 | **NOT_TESTED** |
| M06 | Curriculum & Lesson Planning | `feat/m06-curriculum-frontend` @ `46e09637` | Cand. 1.1 (`92631eab`) | Curriculum schema; Teacher + Principal | Planned Wave 2 | **NOT_TESTED** |
| M07 | Timetable & Substitution | `feat/m07-timetable-frontend` @ `7ef7f618` | Cand. 1.1 (`92631eab`) | Timetable schema; Admin + Teacher | Planned Wave 2 | **NOT_TESTED** |
| M08 | Attendance | `feat/m08-attendance-frontend` @ `b2d76e90` | Cand. 1.1 (`92631eab`) | Attendance schema; Teacher + Parent + Principal | `principal-e2e.spec.ts` | **BLOCKED** |
| M09 | Examinations & Assessments | `feat/m09-examinations-frontend` @ `f6fead02` | `feat/m09-examinations-agent02` @ `17d11af2` | Exams schema; Teacher + Principal | Planned Wave 2 | **NOT_TESTED** |
| M10 | Results & Report Cards | `feat/m10-results-frontend` @ `3a8a58e7` | `feat/m10-results-report-cards-agent03` @ `32984730` | Report cards + publish RPC; Principal + Parent | Planned Wave 2 | **NOT_TESTED** |
| M11 | Fees & Collections | `feat/m11-fees-frontend` @ `dd82abbb` | `feat/m11-fees-collections-agent03` @ `c65d9934` | Fee ledger migrations; Principal + Accountant | `principal-e2e.spec.ts` | **BLOCKED** |
| M12 | Finance & Accounting | `feat/m12-finance-frontend` @ `50fd7b33` | `feat/m12-finance-accounting-agent03` @ `3e1be785` | COA/Journal migrations; Accountant + Principal | Planned Wave 2 | **NOT_TESTED** |
| M13 | HR & Payroll | `feat/m13-hr-payroll-frontend` @ `c1cd6c5b` | `feat/m13-hr-payroll-agent03` @ `6dfc474d` | HR/Payroll migrations; Principal + Accountant | Planned Wave 2 | **NOT_TESTED** |
| M14 | Recruitment & Employee Lifecycle | `feat/m14-recruitment-frontend` @ `ee771195` | `feat/m14-recruitment-agent02` @ `83811099` | Recruitment migrations; Admin + Principal | Planned Wave 2 | **NOT_TESTED** |
| M15 | Transport & Fleet | `feat/m15-transport-frontend` @ `ca6e2a5e` | `feat/m15-transport-fleet-agent03` @ `24b19385` | Transport/Fleet migrations; Admin + Parent | Planned Wave 3 | **NOT_TESTED** |
| M16 | Library | `feat/m16-library-complete-claude` @ `a8a83fe9` (Cross-agent, `PARTIALLY_IMPLEMENTED`) | Same branch (`a8a83fe9`) | Library migrations; Librarian/Admin + Student | Cross-agent pending | **NOT_TESTED** |
| M17 | Inventory & Procurement | `feat/m17-inventory-procurement-claude` @ `0b22992d` (Cross-agent) | Same branch (`0b22992d`) | Procurement migrations; Admin + Principal | Cross-agent pending | **NOT_TESTED** |
| M18 | Communication | `feat/m18-communication-claude` @ `cf26665e` (Cross-agent) | Same branch (`cf26665e`) | Announcements/outbox migrations; Principal + Parent | Cross-agent pending | **NOT_TESTED** |
| M19 | Parent & Student Portals | `feat/m19-parent-student-frontend` @ `96b80ef5` | `feat/m19-parent-student-portals-claude` @ `2496e388` | Portal RLS policies; Parent + Student | Planned Wave 1 | **NOT_TESTED** |
| M20 | Teacher Portal | `feat/frontend-assurance-program-neon` @ `608a3009` / `feat/m20-teacher-portal-frontend-claude` @ `687a0552` | `feat/m20-teacher-portal-claude` @ `81d3ca19` | Teacher portal + student_intake migrations; Teacher | Planned Wave 1 | **NOT_TESTED** |
| M21 | Reception & Visitor Management | `feat/m21-reception-visitors-claude` @ `004c8415` (Cross-agent) | Same branch (`004c8415`) | Visitor gate migrations; Reception/Admin | Cross-agent pending | **NOT_TESTED** |
| M22 | Medical & Student Welfare | `feat/m22-medical-welfare-frontend` @ `38628eb4` | `feat/m22-medical-welfare-claude` @ `6453f64d` | Medical RLS + duty policies; `medical_officer` + denied roles | `access-control.spec.ts` | **BLOCKED** |
| M23 | Facilities & Maintenance | `feat/m23-facilities-frontend` @ `456fc751` | `feat/m23-facilities-maintenance-claude` @ `ffff4db6` | Facilities migrations; Admin | Planned Wave 3 | **NOT_TESTED** |
| M24 | Events & Activities | `feat/m24-events-activities-frontend` @ `95aee6bb` | `feat/m24-events-activities-claude` @ `68f8f77e` | Events migrations; Admin + Teacher + Parent | Planned Wave 3 | **NOT_TESTED** |
| M25 | Documents & Certificates | `feat/m25-documents-certificates` @ `9d85efe3` (Cross-agent `agent03`) | Same branch (`9d85efe3`) | Certificates + QR verify migrations; Principal + Public | Cross-agent pending | **NOT_TESTED** |
| M26 | Analytics & Reporting | `feat/m26-analytics-frontend-neon` @ `a8425b3e` | `feat/m26-analytics-reporting-claude` @ `b8b72062` / Cand. 1.1 (`92631eab`) | Analytics RPCs; Principal + Trustee | Planned Wave 2 | **NOT_TESTED** |
| M27 | Identity & Access Management | `feat/m27-identity-access-frontend-neon` @ `83ebce5d` | `feat/m27-identity-access-claude` @ `eb5e72c8` / Cand. 1.1 (`92631eab`) | IAM 20-route schema; Principal + denied Admin/Teacher | `principal-e2e.spec.ts` | **BLOCKED** |
| M28 | Multi-Campus & Trust | `feat/m28-multicampus-frontend-neon` @ `2679f43e` | `feat/m28-multicampus-claude` @ `fa3bad02` / Cand. 1.1 (`92631eab`) | Multi-campus RPCs (`DEF-M28-SEC-001` pending Claude); Trustee + Principal | Planned Wave 1 | **NOT_TESTED** |
| M29 | Workflow & Governance | `feat/m29-workflow-governance-frontend` @ `0a43d849` | `feat/m29-workflow-governance-claude` @ `1678ea70` | Workflow engine migrations; Principal + Admin | Planned Wave 3 | **NOT_TESTED** |
| M30 | Integrations & External Services | `feat/m30-integrations-frontend-neon` @ `35981664` | `feat/m30-integrations-claude` @ `884ce24c` / Cand. 1.1 (`92631eab`) | Integrations schema; Principal | Planned Wave 3 | **NOT_TESTED** |
| M31 | Hostel & Boarding | `feat/m31-hostel-boarding-frontend` @ `77c77018` | `feat/m31-hostel-boarding-claude` @ `639eb8ab` | Hostel migrations; Warden/Admin | Planned Wave 3 | **NOT_TESTED** |
| M32 | Cafeteria / Mess POS | `feat/m32-cafeteria-mess-pos-frontend` @ `d9e94963` | `feat/m32-cafeteria-mess-pos-claude` @ `57b7f5b8` | Cafeteria POS migrations; Admin + Parent | Planned Wave 3 | **NOT_TESTED** |
| M33 | Alumni & Advancement | `feat/m33-alumni-advancement-frontend` @ `ea19f6b6` | `feat/m33-alumni-advancement-claude` @ `607ed8b9` | Alumni migrations; Admin + Public | Planned Wave 3 | **NOT_TESTED** |
| M34 | Special Education & Safeguarding | `feat/m34-special-education-safeguarding-frontend` @ `573d7e1e` | `feat/m34-special-education-safeguarding-claude` @ `bd80a4c9` | Safeguarding + SEN RLS + audit logs; `safeguarding_lead` + `sen_coordinator` + denied roles | `access-control.spec.ts` | **BLOCKED** |
| M35 | Extended-Day & Clubs | `feat/m35-extended-day-clubs-neon` @ `9b064836` | Cand. 1.1 (`92631eab`) | Extended-day S15 checkout/replay schema; Staff + Parent | `core-workflows.spec.ts` | **BLOCKED** |
| M36 | IT Assets & Classroom Devices | `feat/m36-it-assets-classroom-devices-frontend` @ `1ce0302e` | `feat/m36-it-assets-classroom-devices-claude` @ `5eed2b2b` | IT assets migrations; Admin + Teacher | Planned Wave 3 | **NOT_TESTED** |
| M37 | Accreditation & Compliance | `feat/m37-accreditation-compliance-frontend` @ `20aa17c8` | `feat/m37-accreditation-compliance-claude` @ `62bec888` | CBSE/DPDP compliance migrations; Principal | `principal-e2e.spec.ts` | **BLOCKED** |
| M38 | Campus Helpdesk & Service Desk | `feat/m38-campus-helpdesk-service-desk-frontend` @ `c53cae80` | `feat/m38-campus-helpdesk-service-desk-claude` @ `48448c6d` | Helpdesk ticket migrations; Principal + Staff | `principal-e2e.spec.ts`, `core-workflows.spec.ts` | **BLOCKED** |
