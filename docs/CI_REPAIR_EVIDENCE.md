# Repair evidence

Local results, 24 to 25 December 2026. None of this is a GitHub CI pass: no job can start until billing is fixed, and nothing has been pushed.

## Branches (local only)
| Branch | Base | Commits |
|---|---|---|
| `fix/ci-verify-reliability` | `main` `09fc27d7` | `a4da6f00`, then the commit adding these reports |
| `fix/candidate-1-2-ci-and-lost-fixes` | Candidate 1.2 `10ac313a` | `50a1a3ab`, `ee219d9e`, `5868eac7`, `77d421df` |

## Reproduction of the 19 executed failures
Each failing commit was checked out, the failing test files run with the Node clock set to the run's own test time, then run again with the two fixes applied.

- Before: the same failures and counts as the GitHub log, 19 of 19.
- After: 18 pass. #132 is the migration guard, which the #135 commit corrects.
- These runs used Node 22.

## Full checks on Node 26
| Ref | Typecheck | Lint | Tests | Build |
|---|---|---|---|---|
| `fix/ci-verify-reliability` (`a4da6f00`) | exit 0 | 0 errors, 13 warnings | 1,854 passed | Not completed here: Google Fonts returns 403 |
| #230 commit `f2d30f79` | exit 0 | 0 errors, 13 warnings | 1,853 passed, 1 failed (finance, night-time) | exit 0 |
| Candidate fix (`5868eac7`), with PostgreSQL | exit 0 | 1 error, 29 warnings | 5,494 passed, 2 failed, 22 skipped | see below |
| Candidate fix (`77d421df`) | only test files changed | - | the 2 failing files: 67 passed (Node 22) | exit 0 **with `app/layout.tsx` from `f2d30f79` overlaid** |

The full candidate suite was not repeated after `77d421df`. The overlay is a stand-in to get past blocked font downloads; the branch's own build has not been run here. GitHub runners did fetch the fonts in #111 to #135.

## The two failures found during this audit
Both at 01:05 IST, both fail before the change and pass after it: `alumni-m33.test.ts` and `hostel-m31-concurrency.pg.test.ts` took today's date in UTC, while the database counts the India date.

## Lock-order test
The negative control missed its deadlock once in a loaded full run (`expected 0 to be greater than 0`) and passed alone. The pause was widened from 0.15 s to 1.0 s; the assertion is unchanged. All database test files then passed twice (264 passed, 18 skipped), and it passed in the later full run.

## Never-run branch tips
61 tips: `tsc --noEmit` and the migration guard files passed on all 61 (Node 22). Their full suites, lint and build were not run.

## Database
`main` then the other 105 migrations equals a fresh install (empty database). See the database audit.
