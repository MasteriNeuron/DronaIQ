# DronaIQ go-live readiness (platform assurance, first pass)

Branch `feat/dronaiq-platform-assurance-claude-code`, from `7279c43f`. 24 Dec 2026. **Verdict: NOT ready for production release review.**
No hosted database, provider, production credential or real record was used. Nothing was merged or deployed.

## Evidence
| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` on `7279c43f` | 1 error, 28 warnings |
| `node scripts/check-migration-versions.mjs` | 115 distinct, 0 problems (with the new migration) |
| `npx vitest run` on `7279c43f` | 4085 passed, 3 failed, 200 skipped |
| Real PostgreSQL **16** (reports used 17), `--no-file-parallelism` | 195 passed, 1 failed (D2, fixed; that file then 15/15), 28 skipped |
| New tests plus `tests/security` | 623 passed |

The full suite was not re-run after the fixes. Next build, browser QA, performance, backup/restore and rollback were **not run**.
The 3 failures: `desk-modules-services` (SLA overdue), `unit/site` (inline `style=`), `unit/admin-core` (console pages without their own access check).
The earlier reports list 7; the other four did not fail here.

## Release blockers
| Id | Severity | Blocker | Owner |
|---|---|---|---|
| B1 | release | Module work for M1 to M15, M24, M28 and the screens for many M22 to M38 modules sits on branches that are not merged. "All 38 modules" cannot be verified on one branch. | Owner decides what to merge |
| S13 | P1 | Student export and list ignore campus limits (test `platform-http-exports`, "CONFIRMED GAP") | VS Code Claude; no fix seen on any fetched branch |
| M35 | P2 | Extended-day screens fail the CSP style test and the console access-check test | Gemini Neon; its branch has no commits beyond integration |
| B2 | release | No browser QA; SMS, email, storage and payment providers untested | open |

## Defect register (this pass)
| Id | Severity | Defect | State |
|---|---|---|---|
| D1 | P1 | `/api/media/read-url` let a principal, super admin or office staff with website access sign any private key of the school, including a Module 25 document key seen in an earlier signed link. This skipped revocation, the 60-second limit and the access log. | Fixed: migration `20261231000370` (was 360 before the S13 collision), test `platform-http-media-read-url` (failed before, passes now) |
| D2 | P3 | A Module 4 concurrency test accepted only one of the two conflict codes, so it failed by timing | Fixed (test only) |

D1 notes: apply the migration before the code, or the route answers 503. Nothing in the repository calls this route, so removing it is an option.
Certificate, library and card-photo keys are not covered by this guard and still need review.

## Agent ownership
VS Code Claude: S13. Gemini Neon: M35 frontend and frontend handovers. This branch: platform assurance.

## Not yet done
Business journey, security, integration, database, frontend and performance reports; capability-level classification.
