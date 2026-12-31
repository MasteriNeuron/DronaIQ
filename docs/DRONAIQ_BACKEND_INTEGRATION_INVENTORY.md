# DronaIQ backend integration inventory (Trial Candidate 1)

Remote state fetched 2026-12-24. Trial base: the assurance commit `a9b0056a` plus `integration/dronaiq-platform-hardening-claude` at `4bbab270`.

Zero file counts mean the branch is wholly contained in the trial base. Backend/frontend columns are file counts in the branch's own changes against its merge base (a branch built on another includes that one's files). Migration numbers show the last six digits of the version. Ownership is read from the branch name only.

## Already integrated (in the trial base before this trial) (27)

| Branch | Module | Owner | SHA | Backend files | UI files | Migrations | API areas | Shared files | Ancestry / decision |
|---|---|---|---|---|---|---|---|---|---|
| `feat/link-only-auth` | platform | not named in branch | `5d17c7a8` | 0 | 6 | - | - | DEPLOY_MILESWEB.md | not merged: superseded by main PRs #48 and #49 |
| `feat/m04-parent-guardian-agent02` | M04 | Agent 02 | `d0a1204c` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m16-library-complete-claude` | M16 | Claude | `a8a83fe9` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m17-inventory-procurement-claude` | M17 | Claude | `0b22992d` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m18-communication-claude` | M18 | Claude | `cf26665e` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m19-parent-student-portals-claude` | M19 | Claude | `2496e388` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m20-teacher-portal-claude` | M20 | Claude | `81d3ca19` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m20-teacher-portal-frontend-claude` | M20 | Claude | `687a0552` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m21-reception-visitors-claude` | M21 | Claude | `004c8415` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m22-medical-welfare-claude` | M22 | Claude | `6453f64d` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m23-facilities-maintenance-claude` | M23 | Claude | `ffff4db6` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m25-documents-certificates` | M25 | not named in branch | `9d85efe3` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m26-analytics-reporting-claude` | M26 | Claude | `b8b72062` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m27-identity-access-claude` | M27 | Claude | `eb5e72c8` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m29-workflow-governance-claude` | M29 | Claude | `1678ea70` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m30-integrations-claude` | M30 | Claude | `884ce24c` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m31-hostel-boarding-claude` | M31 | Claude | `639eb8ab` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m32-cafeteria-mess-pos-claude` | M32 | Claude | `57b7f5b8` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m33-alumni-advancement-claude` | M33 | Claude | `607ed8b9` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m34-special-education-safeguarding-claude` | M34 | Claude | `bd80a4c9` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m36-it-assets-classroom-devices-claude` | M36 | Claude | `5eed2b2b` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m37-accreditation-compliance-claude` | M37 | Claude | `62bec888` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/m38-campus-helpdesk-service-desk-claude` | M38 | Claude | `48448c6d` | 0 | 0 | - | - | - | ancestor of the trial base |
| `feat/rbac-step1` | platform | not named in branch | `c40aebf4` | 9 | 3 | 000055 | - | rbac.ts | not merged: already in main as PR #42 |
| `fix/m16-final-remediation-claude` | M16 | Claude | `3613386e` | 0 | 0 | - | - | - | ancestor of the trial base |
| `fix/m16-library-remediation-claude` | M16 | Claude | `0c910b2a` | 0 | 0 | - | - | - | ancestor of the trial base |
| `integration/m17-m28-campus-claude` | M17 | Claude | `ce2953df` | 0 | 0 | - | - | - | ancestor of the trial base |

## Integrated by this trial (was ready) (15)

| Branch | Module | Owner | SHA | Backend files | UI files | Migrations | API areas | Shared files | Ancestry / decision |
|---|---|---|---|---|---|---|---|---|---|
| `feat/m02-admissions-crm-claude` | M02 | Claude | `bbac61ca` | 88 | 3 | 000063, 000064, 000065, 000066, 000067, 000068, 000069, 000070, 000071, 000072, 000073, 000074, 000075 | admin/site-media, admin/upload-url, cron/admissions, cron/site-analytics +10 | migrations-guard.test.ts, DEPLOY_MILESWEB.md, mediaProvider.ts, wiring.ts | merged as 0469029f |
| `feat/m09-examinations-agent02` | M09 | Agent 02 | `17d11af2` | 115 | 0 | 000048, 000049, 000050, 000051, 000052, 000053, 000054 | v1/exams | rbac.ts, registry.ts, migrations-guard.test.ts | merged as b14b01c7 |
| `feat/m1-website-backend` | M1 | not named in branch | `dfc9a2f9` | 78 | 3 | 000063, 000064, 000065, 000066, 000067, 000068, 000069, 000070, 000071 | admin/site-media, admin/upload-url, cron/site-analytics, cron/site-domains +8 | migrations-guard.test.ts, DEPLOY_MILESWEB.md, mediaProvider.ts, wiring.ts | merged as 68984212 |
| `feat/m10-results-report-cards-agent03` | M10 | Agent 03 | `32984730` | 29 | 0 | 010001, 010002, 010003 | v1/report-cards, v1/results | rbac.ts, registry.ts, migrations-guard.test.ts | merged as 8224c0fd |
| `feat/m11-fees-collections-agent03` | M11 | Agent 03 | `c65d9934` | 21 | 0 | 011001 | v1/fees | rbac.ts, registry.ts, migrations-guard.test.ts | merged as b87e80e9 |
| `feat/m12-finance-accounting-agent03` | M12 | Agent 03 | `3e1be785` | 14 | 0 | 012001 | v1/finance | migrations-guard.test.ts | merged as 5ae9c06e |
| `feat/m13-hr-payroll-agent03` | M13 | Agent 03 | `6dfc474d` | 20 | 0 | 013001 | v1/hr | migrations-guard.test.ts | merged as 77eb335a |
| `feat/m14-recruitment-agent02` | M14 | Agent 02 | `83811099` | 83 | 0 | 000060, 000061 | v1/recruitment | rbac.ts, registry.ts, migrations-guard.test.ts | merged as 106c2c3a |
| `feat/m15-transport-fleet-agent03` | M15 | Agent 03 | `24b19385` | 18 | 0 | 015001 | v1/transport | migrations-guard.test.ts | came in through a later branch of the same module |
| `feat/m24-events-activities-claude` | M24 | Claude | `68f8f77e` | 28 | 0 | 000047, 000130 | cron/daily, v1/activities, v1/calendar | rbac.ts, route.ts, migrations-guard.test.ts | merged as de2ee12e |
| `feat/m24-events-activities-copilot` | M24 | Copilot | `089935bd` | 19 | 0 | 000047 | v1/activities | rbac.ts, migrations-guard.test.ts | came in through a later branch of the same module |
| `feat/m28-multicampus-claude` | M28 | Claude | `fa3bad02` | 113 | 3 | 000063, 000064, 000065, 000066, 000067, 000068, 000069, 000070, 000071, 028001, 028002, 028003 | admin/site-media, admin/upload-url, cron/site-analytics, cron/site-domains +10 | rbac.ts, registry.ts, migrations-guard.test.ts, DEPLOY_MILESWEB.md, mediaProvider.ts, wiring.ts | merged as 182cfb0c |
| `fix/m15-acceptance-conditions-gemini` | M15 | Gemini | `352617de` | 28 | 0 | 015001, 015002, 015003, 015004 | cron/daily, cron/transport-gps-prune, device/transport-gps, v1/transport | route.ts, migrations-guard.test.ts, DEPLOY_MILESWEB.md | merged as 67c5fe8c |
| `fix/m15-transport-fleet-remediation-gemini` | M15 | Gemini | `e70021c5` | 28 | 0 | 015001, 015002 | cron/daily, cron/transport-gps-prune, device/transport-gps, v1/transport | route.ts, migrations-guard.test.ts, DEPLOY_MILESWEB.md | came in through a later branch of the same module |
| `integration/dronaiq-platform-hardening-claude` | platform | Claude | `4bbab270` | 0 | 0 | - | - | - | merged as 83d9333e |

## Partially integrated (backend in the trial, frontend not) (27)

| Branch | Module | Owner | SHA | Backend files | UI files | Migrations | API areas | Shared files | Ancestry / decision |
|---|---|---|---|---|---|---|---|---|---|
| `feat/m01-website-frontend` | M01 | not named in branch | `7f8dbe97` | 78 | 18 | 000063, 000064, 000065, 000066, 000067, 000068, 000069, 000070, 000071 | admin/site-media, admin/upload-url, cron/site-analytics, cron/site-domains +8 | migrations-guard.test.ts, DEPLOY_MILESWEB.md, mediaProvider.ts, wiring.ts | not merged: frontend; its backend is already in the trial |
| `feat/m04-contact-change-frontend` | M04 | not named in branch | `6a3fb7df` | 0 | 23 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m04-parent-guardian-frontend` | M04 | not named in branch | `6087b18c` | 0 | 20 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m05-academic-frontend` | M05 | not named in branch | `3cbecce6` | 0 | 18 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m06-curriculum-frontend` | M06 | not named in branch | `80fa4d6f` | 0 | 14 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m07-timetable-frontend` | M07 | not named in branch | `72518499` | 0 | 14 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m08-attendance-frontend` | M08 | not named in branch | `282d9ee4` | 0 | 14 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m09-examinations-frontend` | M09 | not named in branch | `f6fead02` | 115 | 16 | 000048, 000049, 000050, 000051, 000052, 000053, 000054 | v1/exams | rbac.ts, registry.ts, migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m10-results-frontend` | M10 | not named in branch | `39ef1f8c` | 29 | 17 | 010001, 010002, 010003 | v1/report-cards, v1/results | rbac.ts, registry.ts, migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m11-fees-frontend` | M11 | not named in branch | `c68c3d60` | 21 | 14 | 011001 | v1/fees | rbac.ts, registry.ts, migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m12-finance-frontend` | M12 | not named in branch | `aacc5a56` | 14 | 16 | 012001 | v1/finance | migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m13-hr-payroll-frontend` | M13 | not named in branch | `b11964ed` | 20 | 18 | 013001 | v1/hr | migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m14-recruitment-frontend` | M14 | not named in branch | `3fbeaac8` | 83 | 18 | 000060, 000061 | v1/recruitment | rbac.ts, registry.ts, migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m15-transport-frontend` | M15 | not named in branch | `719628c4` | 28 | 18 | 015001, 015002, 015003, 015004 | cron/daily, cron/transport-gps-prune, device/transport-gps, v1/transport | route.ts, migrations-guard.test.ts, DEPLOY_MILESWEB.md | not merged: frontend; its backend is already in the trial |
| `feat/m19-parent-student-frontend` | M19 | not named in branch | `96b80ef5` | 0 | 9 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m22-medical-welfare-frontend` | M22 | not named in branch | `3d5473ae` | 0 | 21 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m23-facilities-frontend` | M23 | not named in branch | `9a476eeb` | 0 | 21 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m24-events-activities-frontend` | M24 | not named in branch | `220ced55` | 28 | 19 | 000047, 000130 | cron/daily, v1/activities, v1/calendar | rbac.ts, route.ts, migrations-guard.test.ts | not merged: frontend; its backend is already in the trial |
| `feat/m29-workflow-governance-frontend` | M29 | not named in branch | `2b850844` | 0 | 21 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m3-student-information-frontend` | M3 | not named in branch | `89f56db9` | 0 | 23 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m31-hostel-boarding-frontend` | M31 | not named in branch | `8404f4b1` | 0 | 23 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m32-cafeteria-mess-pos-frontend` | M32 | not named in branch | `772bf723` | 0 | 25 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m33-alumni-advancement-frontend` | M33 | not named in branch | `be0ac35a` | 0 | 27 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m34-special-education-safeguarding-frontend` | M34 | not named in branch | `f2e83cf6` | 0 | 23 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m36-it-assets-classroom-devices-frontend` | M36 | not named in branch | `44a17dd5` | 0 | 16 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m37-accreditation-compliance-frontend` | M37 | not named in branch | `1ba75d97` | 0 | 18 | - | - | - | not merged: frontend; its backend is already in the trial |
| `feat/m38-campus-helpdesk-service-desk-frontend` | M38 | not named in branch | `2938eb31` | 0 | 17 | - | - | - | not merged: frontend; its backend is already in the trial |

## Conflicting (1)

| Branch | Module | Owner | SHA | Backend files | UI files | Migrations | API areas | Shared files | Ancestry / decision |
|---|---|---|---|---|---|---|---|---|---|
| `feat/authz-v2` | platform | not named in branch | `54c14ace` | 30 | 24 | - | cron/daily, v1/access-grants, v1/approvals, v1/authz +1 | rbac.ts, route.ts | not merged: a second authorization engine (open PR #47) competing with the current one; owner decision |

## Blocked by another agent (1)

| Branch | Module | Owner | SHA | Backend files | UI files | Migrations | API areas | Shared files | Ancestry / decision |
|---|---|---|---|---|---|---|---|---|---|
| `feat/m35-extended-day-clubs-neon` | M35 | Gemini Neon | `68419cbe` | 0 | 31 | - | - | - | not merged: Gemini Neon frontend work (admin guards, CSP) |

## Missing or unavailable (0)

No remote branch provides these contracts, so nothing was integrated for them:

- M35 billing with M11 (extended-day charges never reach fee collections).
- M33 reunion/event RSVP with M24.
- M33 alumni consent with M18.
- M11, M13 and M15 posting into M12 accounting: the adapter `lib/modules/finance/m11-event-adapter.ts` exists but nothing calls it.
- M3 to M8 have no separate backend branch; their backends are in `main`.

## Ready for integration (backend) (0)

None left: every backend branch that was ready has been merged.

## Module dependencies observed

- M2's branch contains M1. M28's branch contains M1 (it was also given M28's own HTTP layer; its database files were already in the base).
- M10 reads M9 result handoffs; its branch does not contain M9, so M9 was merged first.
- M12 follows M11. M24 is what the M26 events report reads.
- M15 and M19 both define `public.transport_parent_summary`; M19's later version dropped M15's guardian check (fixed, see the trial report).
- M21 and M35 use M4's guardian decision function for pickup.
- Frontend branches depend on their module's backend branch.

## Blocked or deferred items

- **S13** (campus-aware student export): VS Code Claude. Partial fix is in the base through `4bbab270`; student detail, guardian list and enrolment reads are still school-wide.
- **M35 frontend** (Gemini Neon, `68419cbe`): carries the server guards for the extended-day admin pages and removes the inline styles that fail two tests here.

## Candidate 1.1 changes

- S13 moves from conflicting or blocked to integrated (`7b8ec6da`).
- M35 frontend: guard and CSP fixes at `68419cbe` integrated. S15 (`9b064836`) is **not on the remote** and stays blocked.
- Unchanged: `feat/authz-v2` (PR #47) is not merged; owner decision.
