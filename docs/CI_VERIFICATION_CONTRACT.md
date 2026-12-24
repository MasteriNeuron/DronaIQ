# Verification contract

## Required for every branch
| Check | Command | Pass means |
|---|---|---|
| Install | `npm ci` | exit 0 |
| Types | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | no errors (warnings allowed) |
| Tests | `npm test` | no failures |
| Build | `npm run build` with the placeholder variables in the workflow | exit 0 |

## Required where the branch has them
- `tests/db/*.pg.test.ts`: run against a disposable local PostgreSQL 16 (`COMMS_PG_URL`, `MC_PG_URL`, `DATABASE_URL`, `LIB_PG_URL`, loopback only). A skipped suite is not a pass.
- A branch that adds a migration: fresh install and upgrade from `main` must give the same schema.

## Informational, not gating
Smoke and screenshot audit; artifact upload.

## Rules
- A job that never started is **not tested**, not failed code and not passed.
- A later pass on another branch or commit does not close an earlier failure.
- Tests use a fixed clock for both the service and the database when the result depends on the time.
- No `skip`, no disabled checks, no edited expectations to fit wrong behaviour.
- A local pass is reported as local, with the Node version.
