# CI forensic audit: Verify branch #111 to #230

Audit date: 24 to 25 December 2026. Sources: GitHub run, job, annotation and log data; local reproduction. Nothing was pushed, merged, deployed, or run against a hosted database.

## Verdict
Three separate problems, none of them one "broken CI":

1. **GitHub billing (95 runs, #136 to #230).** No job started. GitHub's annotation says a payment failed or the spending limit must be raised. No code in these runs was tested by GitHub. Only the repository owner can fix this.
2. **Branch defects inherited from an old base (19 runs).** Two tests that depend on the real clock. All 19 reproduce locally at their own commit and run time.
3. **A workflow weakness (15 of those 19).** The artifact store was full and the older workflow let the upload step fail the job and skip its Summary. `main` already tolerates this.

One further code defect: #116 (`.omit()` on a refined schema), superseded by the later M24 branch, which contains that commit and fixes it. One migration-guard failure, #132, was corrected on its branch.

**Readiness gate (25 Dec):** both repair branches pass typecheck, lint, tests and build on Node 26. The gate also found a defect on the candidate that no CI run showed: no school can be deleted once the Module 35 migration is present. See `CI_REPAIR_EVIDENCE.md`.

## Counts (all 120 runs)
| Outcome | Runs |
|---|---|
| Never started (billing) | 95 |
| Failed after executing | 19 |
| Succeeded (#127, #129, #130, #131) | 4 |
| Cancelled by concurrency (#120, #128) | 2 |

Per-run detail: `CI_RUN_ROOT_CAUSE_MATRIX.md`.

## Control runs
All four used the newer workflow (upload may fail without failing the job) and a complaints service that has the `created_at` line. All four started between 11:40 and 21:42 India time, outside the 23:00 to 05:00 window that trips the finance test. #127, #129 and #130 logged the full-storage warning and passed anyway. A pass proves only the checks that ran: the real-PostgreSQL suites were skipped in every run, so these passes say nothing about concurrency behaviour in M17 or M28.

## Infrastructure checks
| Item | Result |
|---|---|
| Billing / spending limit | Blocking. From run annotations; the settings page itself was not accessed |
| Artifact storage | Quota hit during #111 to #135 |
| Runners | GitHub-hosted `ubuntu-24.04` was assigned for every run up to #135; none since |
| Concurrency | `verify-<ref>`, cancel in progress: explains both cancellations |
| Branch protection / required checks | GitHub reports the feature needs Pro or a public repository, so **no check is enforced on `main`** |
| Actions permissions and cache settings | Not readable from this session (proxy 403). Unverified |

## Run #195
Same as its neighbours: a run and a job record exist, zero steps, no runner, billing annotation.

## Run #230 and the local build
`fix/def-shared-001-local-fonts` @ `f2d30f79c0f5a0042a6fe09415a36c5e6e1eba21`. There is no discrepancy to explain between two builds: the CI job never started, so CI never built this commit. See `CI_REPAIR_EVIDENCE.md`: at that commit the build, typecheck and lint pass locally on Node 26; one clock-dependent test fails at night. #231 (Candidate 1.2) failed the same way.

## Found during the audit
Two tests on the candidate line used the UTC date and failed between 00:00 and 05:30 IST. Fixed on the candidate repair branch. Clock-dependent tests are the recurring weakness: three of the four test defects here are of that kind.

## Not verified
- Never-started commits: branch tips had typecheck and the migration guard files only, not their full test suites, lint or build. Older commits on those branches were not checked.
- Reproductions and the tip sweep used Node 22; the full checks used Node 26, as CI does.
- No browser journeys, no hosted Supabase, no production data.
