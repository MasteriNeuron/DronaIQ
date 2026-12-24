# Shared workflow audit (`.github/workflows/verify-branch.yml`)

| Check | Finding | Action |
|---|---|---|
| Triggers | Every push except `main`, plus manual dispatch. No pull-request trigger | Unchanged |
| Exact commit | `actions/checkout@v4` with no `ref`: tests the pushed SHA | None needed |
| Install | `npm ci`, cached; one lockfile hash across `main`, Candidate 1.2 and the 61 never-run tips | None |
| Node | `26` (floating minor). Actions v4 warn that Node 20 is deprecated | Owner choice: pin a minor, bump actions |
| Failure propagation | Each check is `continue-on-error`, so the API shows the step as passed; only the final step fails | Summary now names every failed check and writes a job summary |
| Summary step | Skipped whenever an earlier step failed the job (15 runs) | `if: always()` added |
| Artifact upload | Old versions failed the job when storage was full | Already fixed on `main` |
| Timeout | None: a hang bills up to six hours | 30 minute job timeout added |
| PostgreSQL | No service: every `*.pg.test.ts` suite skipped silently | Service added **only on the Candidate 1.2 fix branch**; `main` has no such suites |
| Concurrency | Cancels superseded runs of the same branch only | Kept: the newer commit is what needs checking |
| Permissions | `contents: write` for the whole job, held while branch code and `npm ci` scripts run | Recommended: move screenshot publishing to its own job and make the check job read-only. Not done |
| Smoke audit | Starts the app with UI fixtures on, against a hosted Supabase project (publishable key in the file) from every branch | Owner decision: use a disposable or dedicated test project. Not changed |
| Migration validation | Only the static guard tests and in-process replay | Real-PostgreSQL replay arrives with the service above |

## Why the workflow was not split into ten jobs
The brief asks for separated jobs "where appropriate". Each job repeats checkout and install and is billed by the minute, and billing is what is blocking all verification now. One job already reports each check separately. Split it after billing is healthy, if per-check status on the pull request is wanted.

No gate was removed or weakened.
