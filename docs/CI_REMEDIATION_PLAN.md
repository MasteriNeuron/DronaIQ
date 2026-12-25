# Remediation plan

| Priority | Item | State | Who |
|---|---|---|---|
| P0 | Fix GitHub billing (failed payment or spending limit) | Open: blocks all GitHub verification | Owner |
| P1 | `fix/ci-verify-reliability` (from `main`) | Local gate passed at `6a72545c0af3943b376757d2f0278c1ba91a6f1c` | - |
| P1 | `fix/candidate-1-2-ci-and-lost-fixes` (from Candidate 1.2) | Local gate passed at `748c35601fda845f81f9d5549ed25b4ad99524f1`, with the open items below. **Do not use Candidate 1.2 without it** | - |
| P1 | Push, one branch at a time, `main`-based first; read its run before the next | Waiting for billing and owner approval | Owner, then this agent |
| P2 | Module 35 append-only guards are statement-level, so **no school can be deleted**, even an empty one (`ext_audit`, `ext_pickup_events`, `ext_programme_versions`). Needs a new migration, and a decision on what deletion should do when records exist | Open. Settle before the candidate reaches a hosted database | Owner decision, M35 owner |
| P2 | `module13-concurrency.pg.mjs` fails in its cleanup (deletes a school that has append-only loan repayments). Same on its own branch | Open | M13 owner |
| P2 | `module10`, `11`, `12` concurrency scripts only print SKIP: they need data nothing seeds | Open: these checks have not run | Module owners |
| P2 | `module15-guardian-rls-nom4.pg.mjs` expects Module 4 to be absent, so it cannot pass on the candidate. Passes on the M15 branch | Open: retire or restrict on the candidate | M15 owner |
| P2 | Old `feat/m24-events-activities-copilot` tip has the `.omit()` defect | Superseded by `feat/m24-events-activities-claude`. Do not integrate the old tip | - |
| P2 | Lint error in the teacher student-details page | Fixed on the candidate repair branch (code change from `b53e92d2`, Neon as author) | - |
| P2 | Google Fonts fetched at build time | Fixed on both repair branches (`f2d30f79` cherry-picked). `main` itself unchanged | - |
| P2 | Three fixes from `main` dropped by the trial merges | Restored on the candidate repair branch | Owner to accept |
| P3 | Migration version collisions | See `CI_MIGRATION_RECONCILIATION.md` | Integrator |
| P4 | Full verification of current branch tips | Open: they had typecheck and migration guards only | Owner / agents |
| Later | 29 lint warnings (13 on `main`); read-only token for the check job; smoke test off the hosted project; required checks (needs GitHub Pro) | Recommendations | Owner |

Every push to every branch starts a paid run, so push a few at a time.
