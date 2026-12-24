# DronaIQ 38-Module Browser QA Matrix

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Allowed Statuses:** `VERIFIED_FUNCTIONAL` | `FAILED` | `BLOCKED` | `PARTIALLY_VERIFIED` | `NOT_TESTED`  
**Current Summary:** `0 VERIFIED_FUNCTIONAL` · `0 PARTIALLY_VERIFIED` · `0 FAILED` · `8 BLOCKED` (Wave 0 Principal spec authored, awaiting live staging server + synthetic `QA_PRINCIPAL_*` account) · `30 NOT_TESTED`

| Mod | Module Name | Wave 0 Spec Coverage | Desktop | Tablet | Mobile | Overall Status | Blocking / Next Requirement |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| M01 | Website & Digital Presence | Console shell link | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
| M02 | Admissions & Enquiry CRM | `principal-e2e.spec.ts` (`/dashboard/admissions`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
| M03 | Student Information Management | `principal-e2e.spec.ts` (`/dashboard/people`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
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
| M22 | Medical & Student Welfare | Unauth denial in `principal-e2e.spec.ts`; role denial Wave 1 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Requires strict unauthorized-role denial + synthetic-only test data |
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
| M34 | Special Education & Safeguarding | Unauth denial in `principal-e2e.spec.ts`; role denial Wave 1 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Requires strict unauthorized-role denial + synthetic-only test data |
| M35 | Extended-Day & Clubs | Neon branch (`9b064836`) | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Needs integrated staging candidate + synthetic accounts |
| M36 | IT Assets & Classroom Devices | Planned Wave 3 | NOT_TESTED | NOT_TESTED | NOT_TESTED | **NOT_TESTED** | Pending Wave 3 spec + staging server |
| M37 | Accreditation & Compliance | `principal-e2e.spec.ts` (`/dashboard/compliance`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
| M38 | Campus Helpdesk & Service Desk | `principal-e2e.spec.ts` (`/dashboard/support`) | BLOCKED | BLOCKED | BLOCKED | **BLOCKED** | Needs live local/staging server + synthetic Principal |
