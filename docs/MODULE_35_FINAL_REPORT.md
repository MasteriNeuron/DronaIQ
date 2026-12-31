# Module 35 — Extended Day & Clubs: Final Implementation Report

- **Module:** Module 35 — Extended Day & Clubs
- **Branch:** `feat/m35-extended-day-clubs-neon`
- **Base Commit:** `bd80a4c95d62bec5a6401e45e7a531fc2e633f3b` (`feat/m34-special-education-safeguarding-claude`)
- **Worktree:** `C:\Users\Hello\Downloads\dronaiq-m35-neon`
- **Scope:** Full-Stack (PostgreSQL Migration + Security Guards + Service/API Layer + Admin Console + Family Portal + Automated Tests)

---

## 1. Architecture & Strict Ownership Boundaries

Module 35 owns extended-day operations, club operational extensions, concurrency-safe enrolments and waitlists, session scheduling, supervision ratios, isolated extended-day attendance and verified pickup handovers, M11 billing bridge with maker-checker refunds, M18 queued programme notices, and immutable operational audit logs.

### Reused Platform Contracts (Not Duplicated)
- **M24 (`school_clubs`)**: Operational club links (`ext_club_links`) reference M24 clubs without rebuilding club master records.
- **M3 (`students`) & M4/M19 (`guardians`, `student_guardians`, `private.family_ok`)**: Family access and guardian pickup verification reuse M4/M19 ownership predicates.
- **M8 (`student_attendance_records`)**: M35 attendance (`ext_attendance`) is strictly isolated and **never** inserts into or modifies M8 school-day attendance.
- **M11 (`student_invoices`)**: `ext_billing_links` bridges enrolments to M11 invoices. M35 enforces maker-checker refund approval (`refund_requested` → `refund_approved`) and **never** marks a refund completed locally without M11 Finance confirmation.
- **M18 (`private.notify`, `public.emit_domain_event`)**: Programme notices are queued via M18 and reported honestly as `queued` (never `delivered`).
- **M21 (`reception_pickup_handovers`) & M23 (`fac_locations`)**: Optional soft references for gate handovers and campus venues.
- **M27 (`tenant_memberships`, `tenantRoute`) & M28 (`campuses`, `private.campus_scope_state`)**: Tenant isolation and campus scoping enforced in PostgreSQL RPCs.
- **M34 (`sup_accommodations`)**: Read-only safe operational instructions (`ext_safe_accommodations_v1`) for authorised extended-day staff **only** — zero clinical diagnoses, zero medical histories, and zero safeguarding case data.

---

## 2. Database Schema & Security Controls

**Migration:** `supabase/migrations/20261230000220_extended_day_clubs_m35.sql`

- **13 Tenant-Scoped Tables (`ext_*`):**
  1. `ext_duties` (M35 role duties: `coordinator`, `programme_manager`, `instructor`, `supervisor`, `finance_viewer`)
  2. `ext_programmes` (before/after-school, club-extended, holiday, enrichment, special-period programmes)
  3. `ext_programme_versions` (append-only version snapshots)
  4. `ext_club_links` (M24 `school_clubs` operational bridge)
  5. `ext_enrolments` (idempotent, concurrency-safe enrolments & waitlists)
  6. `ext_sessions` (recurring/one-time session instances with supervision minimums)
  7. `ext_staff_assignments` (instructors, supervisors, substitutes)
  8. `ext_attendance` (M8-isolated session attendance & check-in/out state)
  9. `ext_pickup_authorisations` (server-verified authorised pickup persons & custody restrictions)
  10. `ext_pickup_events` (append-only immutable pickup handover ledger)
  11. `ext_billing_links` (M11 invoice bridge, concessions & maker-checker refunds)
  12. `ext_notifications` (M18 queued programme notices)
  13. `ext_audit` (append-only immutable audit log)

- **Hardening:**
  - `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + `REVOKE ALL` from `anon`/`authenticated` + `GRANT` to `service_role` on all 13 tables.
  - Append-only protection triggers on `ext_audit`, `ext_pickup_events`, and `ext_programme_versions`.
  - 52 `SECURITY DEFINER` functions (private helpers + 30 public `ext_*_v1` RPCs) with `SET search_path = ''` and explicit `REVOKE EXECUTE FROM PUBLIC, anon`.
  - Updated `tests/security/migrations-guard.test.ts` with all 13 `ext_*` tables (tenant-scoped table count `440 → 453`).

---

## 3. Backend Service & REST API Layer

- **Service & Validation:** `lib/modules/extended-day/{schemas.ts, service.ts, http.ts}`
  - Strict Zod validation (including stripping arbitrary unverified pickup person names on checkout).
  - Formula-injection-safe CSV export (`csvCell`, `toSafeCsv`) neutralising leading `=`, `+`, `-`, `@`, `\t`, `\r`.
  - Exact HTTP error mapping: `{ denied }` → `403`, `42501` → `403`, `P0404` → `404`, `P0409`/`23505` → `409`, `22023`/`23514`/`22P02` → `400`.
- **32 REST Route Handlers** under `app/api/v1/extended-day/**`:
  - Access & Duties: `GET /access`, `GET/POST /duties`, `DELETE /duties/[id]`
  - Dashboard & Catalog: `GET /dashboard`, `GET/POST /programmes`, `POST /programmes/[id]/status`, `GET/POST /clubs`
  - Enrolments & Waitlist: `GET/POST /enrolments`, `POST /enrolments/[id]/{decide,promote,transfer,cancel}`
  - Sessions & Staff: `GET/POST /sessions`, `GET /sessions/[id]/supervision`, `POST /sessions/[id]/status`, `GET/POST /staff`, `DELETE /staff/[id]`
  - Attendance & Pickup Safety: `GET/POST /attendance`, `POST /attendance/[id]/correct`, `POST /checkin`, `POST /checkout`, `GET/POST /pickups`, `POST /pickups/[id]/revoke`, `GET /pickups/events`
  - Safe Support, Billing, Comms, Reports & Portal: `GET /students/[id]/safe-accommodations`, `GET/POST /billing`, `POST /billing/[id]/{refund-request,refund-decide}`, `POST /notifications`, `GET /reports?kind=...&format=json|csv`, `GET /audit?limit=50`, `GET /portal`

---

## 4. Frontend Console & Family Portal

Designed with the DronaIQ design identity (Midnight Navy `#10243D`, Deep Navy `#0A2142`, Antique Gold `#D2A64A`, warm white surfaces, Manrope headings, Inter UI text, `tabular-nums`, restrained glassmorphism, responsive tables/forms).

- **12 Admin Console Screens** under `app/admin/(console)/extended-day/`:
  1. `page.tsx` — Executive Dashboard, M18 Queued Announcement Composer & Recent Audit
  2. `programmes/page.tsx` — Versioned Programmes Catalogue & Builder
  3. `clubs/page.tsx` — M24 Clubs Operational Integration
  4. `enrolments/page.tsx` — Enrolments, Approvals, Transfers & Withdrawals
  5. `waitlist/page.tsx` — Ordered Waitlist Queue & Concurrency-Safe Promotion
  6. `sessions/page.tsx` — Session Schedule & Live Supervision Ratio Compliance
  7. `staff/page.tsx` — Staff/Instructors Roster & M35 Duty Assignments
  8. `attendance/page.tsx` — M8-Isolated Roll-Call, Audited Corrections & Read-Only M34 Safe Operational Accommodations
  9. `check-in-out/page.tsx` — Safety-First Check-In & Server-Verified Pickup Handover Desk (zero free-text pickup bypass, crimson restricted pickup alerts, immutable handover log)
  10. `pickups/page.tsx` — Authorised Pickup Directory, Custody Restrictions & Handover History
  11. `billing/page.tsx` — Fees, Concessions & M11 Billing Bridge + Maker-Checker Refunds
  12. `reports/page.tsx` — Participation/Attendance/Billing Reports, Safe CSV Export & Immutable Audit Log
- **Family Portal:** `app/portal/extended-day/page.tsx` — Published programme discovery, registration, upcoming sessions, and authorised pickup management.

---

## 5. Verification & Test Evidence

All checks were executed directly in `C:\Users\Hello\Downloads\dronaiq-m35-neon`:

| Check | Result |
|---|---|
| `node scripts/check-migration-versions.mjs supabase/migrations` | **PASS** — 94 distinct versions checked, 0 problems |
| `tsc --noEmit` | **PASS** — 0 errors |
| `eslint --max-warnings 0` (all M35 backend, API, admin UI, portal UI, tests) | **PASS** — 0 errors, 0 warnings |
| `vitest run tests/security/migrations-guard.test.ts` | **PASS** — 481/481 passed |
| `vitest run tests/db/extended-day-m35.test.ts` (real PGlite) | **PASS** — 6/6 passed |
| `vitest run tests/unit/extended-day-m35.test.ts` | **PASS** — 7/7 passed |
| `git diff --check` | **PASS** — clean |

### Known External Verification Boundaries
- Hosted Supabase database migration application, live browser click-through QA, live M11 Finance disbursement confirmation, and live M18 external email/SMS/push delivery remain **EXTERNALLY UNVERIFIED** pending deployment and environment configuration.
