# DronaIQ backend integration: migration report (Trial Candidate 1)

## Candidate 1.2 (2026-12-24)

163 migration files, no duplicate versions. Added since 1.1: `000450` (S13, renumbered from `000400`), `000460` SLA
seconds, `000470` welfare scope, `000480` guardian alert links, `000490` guardian link functions, `000500` exam record
campus scope (all `20261231…`). Verified fresh, upgraded from 1.1, and upgraded over synthetic legacy rows: identical
catalogs. Not applied to any hosted database. The S13 branches named `…360` and `…370` still collide with other
branches.

Dated 2026-12-24. Everything here ran on a disposable local PostgreSQL 16 with synthetic data, using the repo's runner
(`scripts/apply-migrations.mjs`). **No hosted or production database was touched.**

## Result

| Check | Result |
|---|---|
| Migration files | 151 (115 in the integration baseline `4bbab270`, 36 added) |
| Duplicate versions | none (`node scripts/check-migration-versions.mjs`) |
| Fresh database | all applied; a second run applied 0 |
| Upgrade from integration baseline `4bbab270` | 115, then 36 pending: applied |
| Upgrade from `main` `09fc27d7` | 58, then 93 pending: applied |
| Upgrade over seeded synthetic data | 36 applied, row counts unchanged, legacy media left private and unreviewed |
| Catalog, fresh against both upgrades | no difference in functions, columns, relations, constraints, indexes, policies or triggers |
| Base migrations edited | none (the runner's checksum check would have stopped the run) |

Catalog size after integration: 2,856 functions, 10,055 columns, 800 relations, 6,754 constraints, 2,556 indexes,
573 policies, 369 triggers.

## Security properties

| Check | Result |
|---|---|
| Public tables | 773 (baseline 576) |
| Tables without RLS / without forced RLS | 0 / 0 |
| Security-definer functions without a fixed `search_path` | 0 |
| Security-definer functions executable by `anon` or `authenticated` | 0 |
| Table grants to `anon` | 0 |
| New grants to `authenticated` | 175, all `SELECT`; every selectable table has a policy |
| `USING (true)` policies | 1, on `plugin_catalog`, pre-existing and intended |
| Foreign keys | 1,430 to 1,924 |
| Invalid indexes | 0 |
| Unvalidated constraints | 9, 6 of them new: M15's deliberate `NOT VALID` checks on transport tables |

Tenant and campus isolation, function grants and idempotency are exercised by the real-PostgreSQL suites listed in the
trial report. Campus scoping inside the M9 to M15 database functions is largely absent (see the trial report).

## Migrations added to the baseline

- `20261219000047_events_activities_backend.sql`
- `20261219000048_exams_marks_ledger_locks_moderation.sql`
- `20261219000049_exams_configuration_and_scheduling.sql`
- `20261219000050_exams_rooms_seating_invigilation.sql`
- `20261219000051_exams_registration_eligibility_admit_cards.sql`
- `20261219000052_exams_question_bank_blueprints_papers.sql`
- `20261219000053_exams_attendance_incidents_malpractice_rubrics_reevaluation.sql`
- `20261219000054_exams_supplementary_omr_exports_adapters_consumers.sql`
- `20261219000063_website_publishing.sql`
- `20261219000064_website_public_contracts.sql`
- `20261219000065_website_security_hardening.sql`
- `20261219000066_website_assets.sql`
- `20261219000067_media_publication_closure.sql`
- `20261219000068_attachments_and_legacy_cutover.sql`
- `20261219000069_forms_and_attribution.sql`
- `20261219000070_custom_domains.sql`
- `20261219000071_privacy_analytics.sql`
- `20261219000072_admissions_crm_leads.sql`
- `20261219000073_admissions_applications.sql`
- `20261219000074_admissions_documents_assessments_merit.sql`
- `20261219000075_admissions_seats_offers_handoff.sql`
- `20261219010001_m10_results_report_cards.sql`
- `20261219010002_m10_slice11_hardening.sql`
- `20261219010003_m10_atomic_recalc_and_remarks.sql`
- `20261219011001_m11_fees_collections.sql`
- `20261219012001_m12_finance_accounting.sql`
- `20261219013001_m13_hr_payroll.sql`
- `20261219015001_m15_transport_fleet.sql`
- `20261219015002_m15_transport_remediation.sql`
- `20261219015003_m15_acceptance_guardian_rls.sql`
- `20261219015004_m15_notices_guardian_rls.sql`
- `20261220000060_recruitment_planning_candidates_interviews.sql`
- `20261220000061_recruitment_offers_verification_handoff.sql`
- `20261222000130_events_completion_m24.sql`
- `20261231000390_platform_media_key_guard.sql` (was `000370` in Candidate 1)
- `20261231000380_platform_transport_parent_summary_guard.sql`

## Two assurance migrations to note

- **The media key guard is now `20261231000390`, not `000360`.** VS Code Claude's S13 fix took `000360` on the
  integration branch first. Same SQL, new version. The assurance branch still has the old filename and must not be
  merged into integration as it is.
- **`20261231000380` is new.** M19 redefined `public.transport_parent_summary` after M15 had added a guardian
  check to it, which removed the check. This migration restores M15's definition. The integration baseline has the
  same defect and needs this migration too.

## Data finding

`20261219000047` marks existing events as approved and, where `created_by` is empty, records a random UUID as the
approver. That is an invented audit record. It was not changed. Decide before this runs on real data.

## Ordering

Some new versions (for example the M1 files, `20261219000063` to `071`) sort before migrations already applied on the
baseline. The repo runner applies them as pending files, and both upgrade paths gave the same catalog as a fresh build.
`supabase db push` would need `--include-all`; that path was not tested.

## Rollback and forward recovery

- There are no down migrations. Each file runs in its own transaction, so a failing file is rolled back and the run
  stops there; files before it stay applied.
- After a failure: fix forward and run again (applied files are skipped by version and checksum). Never edit an
  applied file.
- To go back to the previous release, restore the database from a backup or point-in-time recovery taken immediately
  before the run. Redeploying old code alone does not undo schema changes.
- Before any hosted run: take that backup, run the runner with its dry-run option, and rehearse on a copy of
  production. None of this has been done.

## Candidate 1.1

This section supersedes the version numbers given above for Candidate 1.

| Version | Migration | Purpose |
|---|---|---|
| `20261231000360` | S13 list and export | from S13 |
| `20261231000370` | S13 related reads | from `7b8ec6da` |
| `20261231000380` | transport parent summary guard | unchanged |
| `20261231000390` | media key guard | moved from `000370`; same SQL |
| `20261231000400` | event approval provenance | legacy approvals marked `legacy_unverified` |
| `20261231000410` | student record campus scope | |
| `20261231000420` | refund processed event | no backfill |
| `20261231000430` | priority M18 notices | |
| `20261231000440` | record-owned storage keys | |

The renamed guard had only been applied to disposable local databases; no shared or hosted database was queried or changed. The assurance branch still carries the guard as `000360` and must not be merged as it is.

Verified on PostgreSQL 16: a fresh build (157 migrations), an upgrade from the integration baseline `4bbab270` (115 + 42) and an upgrade from `main` (58 + 99) give identical functions, columns, relations, constraints, indexes, policies and triggers; a rerun applies nothing. No public table lacks forced RLS, no `SECURITY DEFINER` function lacks a `search_path` or is executable by `anon` or `authenticated`, and there are no invalid indexes. Nine constraints are unvalidated (six new against the baseline: four transport key-strength checks, `transport_gps_events_ttl_max`, `transport_charge_schedules_published_at`).

**Event provenance (`000047`).** It marked every existing event approved, using the creator or a random UUID. `000400` is additive: approvals with no approval record become `approval_basis = 'legacy_unverified'` with approver and time cleared. An upgrade over 24 synthetic legacy events (4 with a creator) left all 24 unverified.
