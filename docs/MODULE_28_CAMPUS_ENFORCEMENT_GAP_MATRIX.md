# Module 28 — campus-enforcement gap matrix (all 38 modules)

**Campus-level isolation is NOT ENFORCED in any module other than Module 28.** M28 is the central campus and trust authority (campuses, scoped memberships, placements, grants, group reporting). Every other module still treats a school as one flat unit. A staff member scoped to one campus, or a school with `strict_scope` on, is restricted only inside M28's own endpoints.

This document does not change any other module. It is the work list for the controlled integration phase.

## What was measured (real PostgreSQL 17, disposable)

Replay of `dfc9a2f` + M28 (3 migrations) + the branch migrations of M4, M9–M16, M18 and either M25 or M24 (never both: they share version `…047`):

| Measure | With M25 | With M24 |
|---|---|---|
| Public tables | 444 | 434 |
| Row-level-security policies | 496 | 486 |
| Policies outside M28 that mention "campus" | **0** | **0** |
| Tables outside M28 with a `campus_id` column | **0** | **0** |
| Tables with the free-text `campus_code` column | 21 | 14 |

Baseline `dfc9a2f` + M28 alone: 0 tables with `campus_code`. M2 (CRM) and `feat/authz-v2` (M27) were **not** in the replay set, so nothing is measured for them here.

`campus_code` tables found: M10 `result_batches`, `result_handoff_ingestions`, `result_policy_versions`; M11 `student_invoices`, `fee_assignments`, `fee_plan_installments`, `fee_structures`; M12 `cost_centres`, `finance_vouchers`, `journal_entry_lines`, `recurring_journal_templates`; M13 `hr_employee_records`; M15 `transport_vehicle_specs`, `transport_zones`; M25 (7) `certificate_issued_snapshots`, `certificate_requests`, `certificate_serial_ledger`, `certificate_serial_policies`, `certificate_template_versions`, `certificate_type_configs`, `certificate_vault_artifacts`.

Naming caution: tables called `campus_media` (M1) and `campus_credentials` (M21) are about the school's physical campus in the everyday sense, not the M28 `campuses` entity. They are not linked to it.

## The adoption pattern (the same for every module)

1. Add `campus_id uuid` with a composite foreign key `(tenant_id, campus_id) → campuses (tenant_id, id)`; keep any existing `campus_code` as is until the backfill is verified.
2. Backfill from `campus_resolve_code_v1` (free-text codes; `campus_legacy_code_audit_v1` lists what does not resolve) or from student placements by the **date of the record**, never the student's current campus (`private.mc_campus_on`, `private.mc_invoice_campus`).
3. Add `private.campus_scope_allows(tenant_id, campus_id)` to the read and write policies of campus-bearing tables; for APIs use `getCampusAccess`, `canAtCampus`, `campusFilter`.
4. Any report that compares campuses uses the same small-group rules as the trust report (`private.mc_group_cells`).

Owner for all rows: the central integration phase, with each module's own agent doing its tables. "Needs" below means what is missing today; nothing in the "Enforcement today" column is claimed beyond what is stated.

## Matrix

Status is from `DRONAIQ_38_MODULE_MASTER_INVENTORY.md`. "Replay" says whether the module's migrations were in the combined replay above.

| # | Module | Status (inventory) | Replay | Existing campus linkage | Enforcement today | Needs for campus enforcement | Priority |
|---|---|---|---|---|---|---|---|
| M1 | Website & Digital Presence | partial + branch backend | baseline | none (`campus_media` is unrelated) | not enforced | Decide if each campus has its own site or page set; otherwise none | Low |
| M2 | Admissions & Enquiry CRM | branch-only (29 tables) | **not in replay** | not measured | not enforced | Campus on leads and applications (admission is per campus); intake counts per campus | High |
| M3 | Student Information | partial | baseline | none; placements live in M28 | not enforced | Policies on `students`/enrollments through placement; the unplaced-student bucket needs an owner | High |
| M4 | Parent & Guardian | branch-only | yes | none | not enforced | Guardian visibility across siblings at different campuses; custody and consent must stay school-wide | High |
| M5 | Academic Management | partial | baseline | none | not enforced | Classes, sections and sessions per campus | Medium |
| M6 | Curriculum & Lesson Planning | partial | baseline | none | not enforced | Frameworks are likely school-wide; lesson plans by campus | Low |
| M7 | Timetable & Substitution | partial | baseline | none | not enforced | Bell schedules and substitutions per campus | Medium |
| M8 | Attendance | partial | baseline | none | not enforced | `attendance_daily` and staff attendance by campus (M28 already attributes by day for reports) | High |
| M9 | Examinations & Assessments | branch-only (62 tables) | yes | none | not enforced | Exam terms, schedules and marks per campus; invigilation | High |
| M10 | Results & Report Cards | branch-only | yes | `campus_code` on 3 tables | not enforced | Map codes to campuses; policies on report cards and promotion batches | High |
| M11 | Fees & Collections | branch-only | yes | `campus_code` on 4 tables, incl. `student_invoices` | not enforced | Reconcile `student_invoices.campus_code` with date-based placement attribution; payments by campus; fee structures per campus | High |
| M12 | Finance & Accounting | branch-only | yes | `campus_code` on 4 tables | not enforced | Cost centres and vouchers by campus; ledger ownership stays with M12; group consolidation rules | High |
| M13 | HR & Payroll | branch-only | yes | `campus_code` on `hr_employee_records` | not enforced | Staff home campus vs. M28 staff scopes (two sources of truth); payroll visibility per campus | High |
| M14 | Recruitment & Employee Lifecycle | branch-only (30 tables) | yes | none | not enforced | Openings per campus; applicant data visibility | Medium |
| M15 | Transport & Fleet | branch-only | yes | `campus_code` on 2 tables | not enforced | Zones, routes, vehicles per campus; driver and parent views | Medium |
| M16 | Library | branch-only | yes | none | not enforced | Books and loans per campus (a shared catalogue across campuses is a product decision) | Medium |
| M17 | Inventory & Procurement | partial | baseline | none | not enforced | A separate M17 completion is planned; campus must not be added there ad hoc | Medium |
| M18 | Communication Platform | branch-only | yes | none | not enforced | Audience selection and sender identity by campus; consent stays school-wide | High |
| M19 | Parent & Student Portals | partial | baseline | none | not enforced | Show the child's campus; no cross-campus leakage between siblings' data | Medium |
| M20 | Teacher Portal | partial | baseline | none | not enforced | Teacher sees only their campus's classes | Medium |
| M21 | Reception & Visitor | partial | baseline | none (`campus_credentials` unrelated) | not enforced | Gate passes and visitors by campus | Medium |
| M22 | Medical & Student Welfare | partial | baseline | none | not enforced | Health records are sensitive: campus scope plus role | High |
| M23 | Facilities & Maintenance | partial | baseline | none | not enforced | Assets and custody by campus | Medium |
| M24 | Events & Activities | branch-only (4 tables) | yes (variant without M25) | none | not enforced | Events and houses per campus or school-wide | Low |
| M25 | Documents & Certificates | partial | yes | `campus_code` on 7 tables | not enforced | Serial series per campus; issuing campus on certificates | High |
| M26 | Analytics & Reporting | partial | baseline | none | not enforced | All MIS and principal pulse queries must use the M28 grouping rules; today they would show school-wide totals to a scoped viewer | High |
| M27 | Identity & Access | partial + authz-v2 | baseline only | uses `membership_scopes` (M28 builds on it) | **partly** (M28 scope rules only) | `feat/authz-v2` not measured; merge decision first; `canAs` plus campus scope must be one check in the API layer | High |
| M28 | Multi-Campus & Trust | this module | yes | the authority | enforced inside M28 only | Remaining work is in the other rows | n/a |
| M29 | Workflow Automation & Governance | missing as an engine | baseline | none | not enforced | Approval chains by campus; M28's maker-checker is the pattern | Medium |
| M30 | Integrations & External Services | partial | baseline | none | not enforced | Payment, messaging and bank accounts per campus or school | Medium |
| M31 | Hostel & Boarding | missing | n/a | none | not enforced | Design campus-aware from the start | n/a |
| M32 | Cafeteria & POS | missing | n/a | none | not enforced | Design campus-aware from the start | n/a |
| M33 | Alumni & Advancement | partial | baseline | none | not enforced | Alumni belong to the school; campus is an attribute only | Low |
| M34 | Special Education & Safeguarding | missing | n/a | none | not enforced | Safeguarding data must be campus-scoped and role-gated from the start | n/a |
| M35 | Extended Day & Clubs | partial | baseline | none | not enforced | Clubs per campus | Low |
| M36 | IT Assets & Classroom Devices | partial | baseline | none | not enforced | Assets by campus | Low |
| M37 | Accreditation & Compliance | partial | baseline | none | not enforced | Compliance disclosure is per school; campus-level compliance alerts exist only in M28 | Medium |
| M38 | Campus Helpdesk & Service Desk | partial | baseline | none | not enforced | Tickets routed and visible by campus | Medium |

"None" in the linkage column means: no `campus_code` and no `campus_id` column in the replayed schema, for modules that were replayed. For modules marked "not in replay" nothing is claimed.

## Known unknowns

- M2 and `feat/authz-v2` were not replayed. Their rows must be re-measured before integration.
- Priority is a proposal based on data sensitivity (people, money, health) and not an agreed schedule.
- M24 and M25 cannot be loaded together today because both use migration version `…047` (found by scanning the branches); the replay therefore has two variants.
