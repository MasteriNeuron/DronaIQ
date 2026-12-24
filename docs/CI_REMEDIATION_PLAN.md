# Remediation plan

| Priority | Item | State | Who |
|---|---|---|---|
| P0 | Fix GitHub billing (failed payment or spending limit) | Open: blocks all GitHub verification | Owner |
| P0 | Then push the two repair branches and read their runs | Open: push needs owner approval | Owner, then this agent |
| P1 | `fix/ci-verify-reliability` (from `main`): job timeout, named failures, date-proof finance test | Done locally | - |
| P1 | `fix/candidate-1-2-ci-and-lost-fixes` (from Candidate 1.2): the above plus PostgreSQL service, lock-order test window, India-date fix in two tests | Done locally | - |
| P1 | Three fixes from `main` that the trial merges had dropped (complaint timestamps, path-mounted alumni sign-up, name/email checks) | Restored on the 1.2 fix branch. **Do not use Candidate 1.2 without it** | Owner to accept |
| P2 | Lint error on the 1.2 line (`app/portal/teacher/student-details/page.tsx`) | Open: fixed by `b53e92d2`, owned by the Neon agent; not duplicated | Neon agent |
| P2 | `.omit()` load failure on `feat/m24-events-activities-copilot` | Open; retire the branch or fix it there | M24 owner |
| P2 | Google Fonts fetched at build time | `fix/def-shared-001-local-fonts` exists; needs integration by the frontend owner | Frontend owner |
| P3 | Migration version collisions | Never merge the colliding files; see the database audit | Integrator |
| P4 | Re-run all current branch tips on GitHub once billing works | Open | Owner / agents |
| Later | Read-only token for the check job; smoke test off the hosted project; make Verify branch required (needs GitHub Pro) | Recommendations | Owner |

One side effect of being blocked: every push to every branch starts a paid run. Pushing many agent branches at once will use minutes quickly.
