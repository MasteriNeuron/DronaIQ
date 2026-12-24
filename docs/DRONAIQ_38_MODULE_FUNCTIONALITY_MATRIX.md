# DronaIQ 38-module functionality matrix (first pass)

Measured on `integration/dronaiq-platform-hardening-claude` at `7279c43f`, 24 Dec 2026. **Module level only**: capabilities inside each module are not yet classified. No module is VERIFIED_FUNCTIONAL: no browser journey has been run. Backend test results are in `DRONAIQ_GO_LIVE_READINESS_REPORT.md`.
The status is a judgement from which routes, screens and branches exist; screens were matched by path, not opened. Numbers in brackets are route files under `app/api/v1`.

| # | Module | On the integration branch | Related work NOT on it | Status |
|---|---|---|---|---|
| 1 | Website and digital presence | admin/website, app/sites | feat/m1-website-backend, feat/m01-website-frontend | IMPLEMENTED_NOT_VERIFIED |
| 2 | Admissions and enquiry CRM | api admissions (3), admin/admissions | feat/m02-admissions-crm-claude | IMPLEMENTED_NOT_VERIFIED |
| 3 | Student information | api students (5), student-intake (5) | feat/m3-student-information-frontend | IMPLEMENTED_NOT_VERIFIED |
| 4 | Parent and guardian | api family (85, shared with M19), guardians (2) | M4 frontend branches (2) | PARTIALLY_IMPLEMENTED |
| 5 | Academic management | api academic (17), academics (4) | feat/m05-academic-frontend | PARTIALLY_IMPLEMENTED |
| 6 | Curriculum and lesson planning | principal/lesson-plans | feat/m06-curriculum-frontend | PARTIALLY_IMPLEMENTED |
| 7 | Timetable and substitution | api timetable (7) | feat/m07-timetable-frontend | PARTIALLY_IMPLEMENTED |
| 8 | Attendance | api attendance (8), biometric (1) | feat/m08-attendance-frontend | PARTIALLY_IMPLEMENTED |
| 9 | Examinations and assessments | api exams (7) | M9 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 10 | Results and report cards | api report-cards (2) | M10 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 11 | Fees and collections | api payments (9), billing (6), admin/fees | M11 backend and frontend branches | IMPLEMENTED_NOT_VERIFIED |
| 12 | Finance and accounting | api finance (48) | M12 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 13 | HR and payroll | api payroll (10), staff (4), leave (6) | M13 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 14 | Recruitment and lifecycle | api recruitment (6) | M14 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 15 | Transport and fleet | api transport (10), principal/transport, portal/driver | M15 backend, frontend and two fix branches | IMPLEMENTED_NOT_VERIFIED |
| 16 | Library | api library (51), portal/library | none | IMPLEMENTED_NOT_VERIFIED |
| 17 | Inventory and procurement | api inventory (14), principal/inventory, procurement, assets | none | IMPLEMENTED_NOT_VERIFIED |
| 18 | Communication | api comms (28), principal/comms | none | IMPLEMENTED_NOT_VERIFIED |
| 19 | Parent and student portals | portal/parent, portal/student | feat/m19-parent-student-frontend | IMPLEMENTED_NOT_VERIFIED |
| 20 | Teacher portal | api teacher (10), portal/teacher | none | IMPLEMENTED_NOT_VERIFIED |
| 21 | Reception and visitors | api reception (26), portal/reception | none | IMPLEMENTED_NOT_VERIFIED |
| 22 | Medical and welfare | api medical (48), welfare (6) | feat/m22-medical-welfare-frontend | PARTIALLY_IMPLEMENTED |
| 23 | Facilities and maintenance | api facilities (53) | feat/m23-facilities-frontend | PARTIALLY_IMPLEMENTED |
| 24 | Events and activities | api activities (7), calendar (6) | M24 backend and frontend branches | PARTIALLY_IMPLEMENTED |
| 25 | Documents and certificates | api documents (16), certificates (22), portal/documents | none | IMPLEMENTED_NOT_VERIFIED |
| 26 | Analytics and reporting | api reports (13), mis (4) | no screen found by name | PARTIALLY_IMPLEMENTED |
| 27 | Identity and access | api iam (20), admin/roles (core only) | no M27 screen found | PARTIALLY_IMPLEMENTED |
| 28 | Multi-campus and trust | lib/modules/multicampus; no api/v1 area | feat/m28-multicampus-claude | PARTIALLY_IMPLEMENTED |
| 29 | Workflow and governance | api workflow (29) | feat/m29-workflow-governance-frontend | PARTIALLY_IMPLEMENTED |
| 30 | Integrations | api integrations (29), admin/integrations (core) | no M30 screen found | PARTIALLY_IMPLEMENTED |
| 31 | Hostel and boarding | api hostel (50) | feat/m31-hostel-boarding-frontend | PARTIALLY_IMPLEMENTED |
| 32 | Cafeteria and POS | api cafeteria (63) | feat/m32-cafeteria-mess-pos-frontend | PARTIALLY_IMPLEMENTED |
| 33 | Alumni and advancement | api alumni (67), portal/alumni (earlier desk) | feat/m33-alumni-advancement-frontend | PARTIALLY_IMPLEMENTED |
| 34 | Special education and safeguarding | api safeguarding (21), student-support (31) | feat/m34-...-frontend | PARTIALLY_IMPLEMENTED |
| 35 | Extended day and clubs | api extended-day (32), admin and portal screens | none | IMPLEMENTED_NOT_VERIFIED |
| 36 | IT assets and devices | api it-assets (59) | feat/m36-...-frontend | PARTIALLY_IMPLEMENTED |
| 37 | Accreditation and compliance | api compliance (80) | feat/m37-...-frontend | PARTIALLY_IMPLEMENTED |
| 38 | Helpdesk and service desk | api helpdesk (58) | feat/m38-...-frontend | PARTIALLY_IMPLEMENTED |
