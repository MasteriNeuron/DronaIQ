# Migration and database audit

Scope: 134 remote refs, 163 distinct versions; `main` has 58 migrations, Candidate 1.2 has 163. Local PostgreSQL 16 with a shim for Supabase roles and auth. No hosted database was touched.

## Version collisions (same version, different file)
| Version | File A | File B |
|---|---|---|
| 20261219000048 | `exams_marks_ledger_locks_moderation` (5 branches) | `library_management_completion` (`fix/m16-library-remediation-claude`) |
| 20261219000049 | `exams_configuration_and_scheduling` (5) | `library_workflows` (same branch) |
| 20261231000360 | `platform_media_key_guard` (assurance branch) | `platform_student_list_campus_scoped` (11) |
| 20261231000370 | `platform_media_key_guard` (Candidate 1) | `platform_student_related_reads_campus_scoped` (4) |
| 20261231000400 | `platform_event_approval_provenance` (Candidate 1.1 line) | `platform_remaining_student_reads_scoped` (`fix/s13-remaining-student-read-scope`) |

No branch contains two files with one version, and no filename has two different contents. The collisions bite only when branches are merged. **Do not merge the right-hand (or old M16) files as they stand**: the candidate line already carries the reconciled versions. Whether any of these was ever applied to a hosted database is not known from the repository.

## Upgrade paths
| Test | Result |
|---|---|
| A. Empty database to Candidate 1.2 | Passes (163 migrations) |
| B. Candidate 1.1 to 1.2 | Identical catalog to fresh install (Candidate 1.2 report) |
| C. `main` to candidate | 58 then 105 migrations: `pg_dump --schema-only` identical to fresh, comparing sorted lines (88,296) |
| D. Upgrade after a new repair migration | Not applicable: no migration was added by this audit |

All of `main`'s migrations are unchanged on the candidate, and none of the 105 new ones sorts before `main`'s newest.

## Limits
- C ran on an **empty** database: constraints and backfills against existing rows are not exercised.
- Comparing sorted lines ignores order, so a column-order difference would not show.
- Re-running a migration (idempotency) and rollback were not tested; the project is forward-only.
- The shim is not Supabase: storage, hosted auth and platform grants are not covered.
- Hosted migration history and checksums were not read.

## The one migration failure in the runs
#132: guard expectations lagged new tables, and `private.m17_guard_location_campus` lacked a revoke from public/anon. The #135 commit on the same branch passes the guard.
