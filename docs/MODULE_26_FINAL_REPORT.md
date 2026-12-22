# Module 26: Analytics and Reporting. Final report

Branch `feat/m26-analytics-reporting-claude`, built on the Module 23 branch (`ffff4db6`), which already holds M21, M22, M23 and M28. Not merged, not deployed, **no migration applied anywhere real**. Backend only; the screens are built separately (see the API contract below).

## What already existed, and was reused (nothing was rebuilt)

| Existing | Where | How M26 uses it |
|---|---|---|
| Fee, attendance, admissions and academics MIS summaries | `mis_financial_summary`, `mis_admissions_funnel` (migration 027), `/api/v1/mis/*` | The fees report takes payment modes and overdue ageing from `mis_financial_summary`; the admissions report and tile come from `mis_admissions_funnel`. The old `/api/v1/mis/*` routes are untouched. |
| Campus rollups, comparison and trust reports | M28: `private.school_rollup`, `campus_comparison_v1`, `trust_report_v1`, `trusts.min_cell_size` | Dashboard tiles come from `school_rollup`; the campus-comparison report wraps `campus_comparison_v1`; the minimum group size is the linked trust's `min_cell_size`. Trust-level reports remain M28's `trust_report_v1` / `trust_benchmark_v1` (not duplicated). |
| Operational intelligence | `ops_summary_data` | The operations report and dashboard tile wrap it. |
| Academic intelligence | `learning_gap_detections`, `attendance_chronic_absentees` | Early-warning indicators count students with an open gap or chronic absence. Only counts leave the database. |
| Event analytics | M24 `activities_event_analytics_v1` | The events report wraps it when M24 is installed; otherwise the report says it is unavailable (503), and the catalogue marks it `available: false`. |
| CSV writer with formula guard | `lib/modules/bulk-import/csv` | CSV exports use `toCsv`. |
| Notifications, audit | `private.notify`, `dpdp_audit_logs` | Subscribers are notified in-app; every run, export, save, schedule and snapshot read is audited. |

## What M26 adds (the genuine gaps)

Migration `supabase/migrations/20261223000140_analytics_reporting_m26.sql` (1,014 lines):

- **5 tables**, all with forced row level security, no client grants, service role only: `rpt_saved`, `rpt_schedules`, `rpt_subscriptions`, `rpt_runs` (audit and snapshots), `rpt_cache`.
- **17 public functions** (`report_*_v1`, service role only) and **34 private helpers**.
- **13 reports** in one catalogue: `enrollment`, `attendance`, `results`, `early_warning`, `fees`, `admissions`, `staff`, `staff_leave`, `transport`, `inventory`, `operations`, `campus_comparison`, `events`.
- Filters: academic session, class, section, campus, date range, and a per-report `group_by`.
- A principal dashboard with a 2-minute cache.
- Saved reports (shareable to roles that may run them), schedules (daily, weekly, monthly, CSV or Excel), subscriptions, snapshots kept 30 days, and an audit list.
- CSV and Excel files, built by the service from a result the database already made safe. The Excel file is a hand-written package (no spreadsheet library is installed).
- `GET /api/cron/reports` runs due schedules. Cron line added to `docs/DEPLOY_MILESWEB.md` (`5 * * * *`).

## Who can run what

The role check is in the database (`private.rpt_may`) and cannot be bypassed by the service. Teachers, parents and students have no school-wide report access.

| Report | super_admin, principal | trustee | admin_staff | accountant |
|---|---|---|---|---|
| enrollment | yes | yes | yes | yes |
| attendance, results | yes | yes | yes | no |
| early_warning | yes | no | yes | no |
| fees | yes | yes | no | yes |
| admissions, transport, operations | yes | yes | yes | no |
| staff, staff_leave | yes | yes | no | no |
| inventory | yes | yes | yes | yes |
| campus_comparison | yes | yes | yes | yes |
| events | yes | no | yes | yes |

Campus scope comes from M28 (`private.campus_scope_state`). A person scoped to some campuses sees only those campuses, cannot name another (404), and cannot run a report that cannot be narrowed to a campus (admissions, transport, inventory, operations: 403). A campus filter on those reports is refused for everyone (422). Another school's ids answer 404.

## Privacy: how small groups and identities are protected

- **No report returns a student or an employee.** Every row is an aggregate. There are no student-level filters, no ids in results, and the early-warning report returns counts only.
- **Minimum group size.** Any row that describes fewer people than the school's minimum (the linked trust's `min_cell_size`, else 10, never below 5) is withheld. Its `n` becomes `null` and the row is marked `suppressed`.
- **Complementary suppression.** If the withheld rows add up to less than the minimum, the next smallest row is withheld as well, so a withheld group cannot be worked out by subtraction from the rest. Reports that stack several tables (fees) are suppressed one table at a time.
- **Totals and conversion figures are left out whenever anything in the report was withheld.**
- **Cell-level suppression** in early warning: a count of 1 to (k−1) in any indicator column is withheld on its own.
- **Dashboard** people tiles (students, seat use, attendance, staffing ratio, admissions) are `null` when the covered population is below the minimum. Finance tiles are for roles that may see finance. School-wide tiles (admissions, operations, low stock) are not shown to a campus-scoped person.
- **Files cannot carry more than the screen.** An export is a run, and the file is built from that result only. A withheld cell is written as the word `withheld`, never as zero or blank. CSV cells starting with `= + - @` are neutralised.
- **Audit.** Every run, export, saved-report change, schedule change, subscription change and snapshot read is written to `dpdp_audit_logs`; `rpt_runs` records who, which role, which campuses, parameters, row count and how many rows were withheld. It never stores the rows of a manual run.
- **Cache keys** include the report, parameters, the campuses covered and the minimum group size, so one person's scope is never served to another.
- **Rate limits** (checked under a per-person lock, so races cannot exceed them): 300 runs and 30 exports per person per hour; 20 active schedules per person.
- **Limits:** date range up to 800 days, 5,000 rows, a 20-second statement timeout.

### Known limits (honest)

- **Differencing across different filters cannot be fully prevented.** Someone who may run both "Class 5" and "Class 5, campus Main" can subtract. The mitigations are suppression, complementary suppression, no student-level filters, and the run audit. A person who needs to be trusted with campus-level numbers should be scoped, not school-wide.
- Admissions, transport, inventory and operations are school-wide only; a campus-scoped person gets 403 for them.
- Fee ageing and payment-mode rows come from the existing MIS summary, so they appear only when no class, section or campus filter is set.
- Transport rider counts are per route; a route with fewer riders than the minimum is withheld.
- Scheduled delivery is **in-app only** (a notification and a stored snapshot). No email, SMS or WhatsApp is sent, and no provider is called. Downloading a snapshot re-checks the person's role and campus scope.
- A subscriber whose campus scope does not cover a snapshot is not notified and cannot read it.
- The events report exists only where Module 24 is installed.
- Excel files were verified by reading the package back (every part, CRC and size) and parsing the sheet XML. They were **not** opened in Excel or LibreOffice here.
- Trends are computed from the source rows at run time (attendance by month, leave by month). M26 keeps no history of its own beyond the run audit and 30-day snapshots, so a figure cannot be reproduced for a past date after the source rows change.

## API contract (for Gemini Neon)

All routes: tenant session required, permission `mis:read`, plugin `core.mis_reports`. Errors: `403` forbidden (role), `404` not found or out of scope, `409` conflict (duplicate name, stale version), `422` invalid value or parameter, `429` rate limited, `503` the events module is not installed. A person may call only what their role allows; render by the catalogue.

### Result shape (every report)

```json
{
  "report": "enrollment", "label": "Enrolment and demographics",
  "columns": [{"key":"group","label":"Group","type":"text"},{"key":"n","label":"Students","type":"count"},{"key":"share_pct","label":"Share %","type":"percent"}],
  "rows": [{"group":"Class 5","n":17,"share_pct":100}, {"group":"Class 6","n":null,"suppressed":true}],
  "meta": {"params":{}, "min_group_size":10, "suppressed_rows":1, "row_count":2, "cached":false, "generated_at":"…", "campus_ids":null, "campus_filter_applied":false, "note":"…", "duration_ms":12, "run_id":"uuid"}
}
```

Column `type` is `text`, `count`, `number`, `percent` or `money` (money is in paise). A row with `suppressed: true` has `n: null` and no figures. A `null` in a `count` column on a non-suppressed row is a withheld cell. Show both as "withheld", never as 0. The fees report mixes sections in one list; group rows by `section` (`by_group`, `by_payment_mode`, `overdue_ageing`).

### Routes

| Method and path | Purpose | Body or query |
|---|---|---|
| `GET /api/v1/reports/catalog` | Reports this person may run, each with `key`, `label`, `group`, `campus_aware`, `group_by[]`, `params[]`, `available`, `blocked_by_scope`; also `role`, `campus_scope`, `min_group_size` | none |
| `GET /api/v1/reports/dashboard` | Principal dashboard tiles and meta (`people_tiles_withheld`, `covers`, `cached`) | `?campus_id=` |
| `POST /api/v1/reports/run` | Run a report | `{report_key, params, use_cache?}` |
| `POST /api/v1/reports/export` | Run and download | `{report_key, params, format: "csv"\|"xlsx"}`; returns the file |
| `GET /api/v1/reports/saved` | Saved reports mine or shared with my role | none |
| `POST /api/v1/reports/saved` | Save | `{name, report_key, params, shared_roles[]}` |
| `PUT /api/v1/reports/saved/{id}` | Update (owner only) | same plus `expected_version` (409 if stale) |
| `DELETE /api/v1/reports/saved/{id}` | Archive; its schedules stop | none |
| `GET /api/v1/reports/saved/{id}/run` | Run a saved report as the caller (their own scope) | `?format=csv\|xlsx` downloads (counts as an export) |
| `GET /api/v1/reports/schedules` | Schedules I own or subscribe to | none |
| `POST /api/v1/reports/schedules` | Schedule a saved report; the owner is subscribed | `{saved_id, cadence: daily\|weekly\|monthly, weekday?(1-7, weekly), month_day?(1-28, monthly), hour_ist?(0-23, default 7), format?}` |
| `PATCH /api/v1/reports/schedules/{id}` | Pause or resume (owner; resuming clears failures) | `{active}` |
| `POST` / `DELETE /api/v1/reports/schedules/{id}/subscription` | Subscribe or unsubscribe me | none |
| `GET /api/v1/reports/runs` | My runs, and snapshots I am subscribed to | `?limit=` |
| `GET /api/v1/reports/runs/{id}` | A stored snapshot | `?format=csv\|xlsx` downloads it |
| `GET /api/v1/reports/audit` | Who ran or exported what (principal and super_admin only) | `?from=&to=&limit=` |
| `GET /api/cron/reports` | Cron only (bearer `CRON_SECRET`); runs due schedules | none |

### Report parameters

`academic_session_id` (default: the active session), `class_id`, `section_id`, `campus_id`, `from`, `to` (dates, defaults per report), `as_of`, `exam_term_id` (required for `results`), `group_by` (per report; the first entry is the default). Unknown parameters are refused with 422. Valid `group_by` values: enrollment `class, section, gender, category, rte, age_band, campus`; attendance `overall, class, section, month, campus`; results, early_warning and fees `class, section, campus`; staff `category, department, designation, status, campus`; staff_leave `leave_type, month, department`.

### Notifications

A due schedule creates an in-app notification (category `system`, title "Scheduled report ready: <name>", link `/reports/runs/<run id>`) for each subscriber whose role and campus scope cover it. The link path is a suggestion for the screen builders; no screen exists yet.

## Tests and checks (all synthetic data)

| Check | Result |
|---|---|
| PGlite workflows: catalogue and access, metric accuracy against source rows, cross-module dashboard, small-group and complementary suppression, trust minimum, campus, tenant and role scope, cache isolation, exports and rate limit, saved, schedule, subscription, due job, three-failure pause, audit, table and function lockdown (31 tests) | PASS |
| Unit: CSV and Excel package (zip structure, CRC, XML escaping, control characters, formula guard, withheld cells), request shapes, error mapping (10 tests) | PASS |
| Real PostgreSQL 17, separate connections: whole migration chain replay, RLS and grant lockdown, 3,000-student school (enrollment 41 ms, attendance 179 ms, results 21 ms, fees 38 ms, early warning 198 ms; totals match the source rows), 8 connections on one cached report (one cache row), 48 racing exports stop at exactly 30, 6 workers on one due schedule run it once, other school sees nothing (7 tests, run repeatedly, 0 failures) | PASS |
| Same real PG17 chain with Module 24's migrations added (events report returns live M24 analytics) | PASS |
| Security guards (migration source and API; 321 scoped tables, +5) | PASS |
| `tsc --noEmit`, ESLint on all new files | PASS |
| Migration version check (86 versions, 0 collisions) | PASS |
| `next build` | PASS |
| Full suite | 6 failures, all identical on the untouched base `ffff4db6`: `financial-intelligence-3b` large refund, `desk-modules-services` complaint SLA, `hero-studio`, `site-nonce-navigation`, two in `site-phone-header`. None touch M26. |
| Hosted database, live email/SMS, opening the Excel file in Excel, a browser click-through | EXTERNALLY UNVERIFIED / NOT RUN |

Real PG17 tests need `LIB_PG_URL=postgres://…@127.0.0.1:<port>/postgres`; `M26_MIG_DIR` replays a different migration folder.

## For the next session

- Screens: reports hub, report viewer with filters, dashboard, saved and scheduled lists, run history. Not built.
- Trust-level report screens use M28's existing `trust_report_v1` service in `lib/modules/multicampus`.
- Next module: **M27 Identity and Permissions**.
- Left unfinished from earlier: the M4 contact-change screens (`feat/m04-contact-change-frontend-claude`, not pushed).
