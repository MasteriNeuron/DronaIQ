# Repair evidence

Local results, 24 to 25 December 2026. **None of this is a GitHub CI pass.** No job can start until billing is fixed, and nothing has been pushed.

## Branches (local only)
| Branch | Base | Tested commit |
|---|---|---|
| `fix/ci-verify-reliability` | `main` `09fc27d7dc782e7ec7bb2106738ce6153573cc06` | `6a72545c0af3943b376757d2f0278c1ba91a6f1c` (later commits are reports only) |
| `fix/candidate-1-2-ci-and-lost-fixes` | Candidate 1.2 `10ac313a120c96fb844cb9f7d900636a58760288` | `748c35601fda845f81f9d5549ed25b4ad99524f1` |

## Readiness gate (25 December)
Fresh clone at the exact commit, `npm ci`, Node 26.15.1, new PostgreSQL 16.16 instance (UTC). No file overlays.

| Check | `main`-based | Candidate-based |
|---|---|---|
| `npm ci` | exit 0 | exit 0 |
| `npm run typecheck` | exit 0 | exit 0 |
| `npm run lint` | exit 0: 0 errors, 13 warnings | exit 0: 0 errors, 29 warnings |
| `npx vitest run` | exit 0: 118 files; 1,854 passed, 0 skipped | exit 0: 295 files passed, 4 skipped; 5,496 passed, 22 skipped |
| `npm run build` | exit 0 | exit 0 |
| Google Fonts URLs in `.next/static` and `.next/server` | 0 files | 0 files |

The 13 warnings: `no-img-element` 7, `no-location-assign-relative-destination` 2, `no-unused-vars` 2, `no-css-tags` 1, `exhaustive-deps` 1. None suppressed.

### The 22 skipped tests
| Tests | Why skipped | Result when switched on |
|---|---|---|
| 5 (M24 with M28, M23, M22, M21) | needs `M24_MIG_DIR` | passed, pointed at the branch's migrations |
| 12 (M16, M19, M22 against the real Module 4) | needs `M04_MIGRATIONS_DIR` | passed, pointed at an empty folder so the candidate's own Module 4 is used (its four files are identical to the M4 branch's) |
| 4 (vault with stand-in M4/M28) | off by design when the real M28 is present | not run; the cross-module replay script covers the real M4/M28 path |
| 1 | placeholder that says to set a database URL | nothing to run |

### Standalone database scripts (`npm test` never runs these)
| Script | Result on the candidate |
|---|---|
| `module15-concurrency` | 5 of 5 |
| `module15-guardian-rls` | 17 of 17 |
| `module15-guardian-m4` | 8 of 8 |
| `module15-harness-mutation` | 6 of 6 mutants caught |
| `module25-concurrency` | pass |
| `module25-cross-module-replay` | pass |
| `module15-remediation` | **37 of 38**: school deletion blocked (below). 38 of 38 on the M15 branches |
| `module15-guardian-rls-nom4` | **3 of 7**: expects Module 4 absent. 7 of 7 on the M15 acceptance branch |
| `module13-concurrency` | **exit 1**: both concurrency checks pass, then cleanup cannot delete the school. Same on the M13 branch |
| `module10`, `module11`, `module12` concurrency | **not run**: exit 0 but print SKIP for lack of seeded data |

The M15 "guardian" scripts were given an empty `M4_MIGRATIONS_DIR` on the candidate.

### Defect: a school cannot be deleted
On a database with all 163 migrations, deleting a newly inserted, empty school fails: `append-only table cannot be modified or truncated`, from `private.ext_append_only_guard` (Module 35, `20261230000220`). The guard is per statement, so it fires when the cascade touches the table even with no rows. Application code was searched and does not delete schools. Not changed.

### Upgrade paths (same clean instance, empty data)
| Path | Result |
|---|---|
| empty to candidate (163) | applies |
| `main` (58) then 105 | schema identical to fresh (88,296 sorted lines) |
| Candidate 1.1 (157) then 6 | identical |
| Candidate 1.2 to repair branch | no migration changed |

Existing-data backfills, hosted history, rollback and Supabase-specific behaviour are not covered.

### The three restored fixes (`50a1a3ab`)
Complaint timestamps, path-mounted alumni sign-up and alumni name/email validation are in the tested tree; `alumni-public-signup`, the desk service tests and the rest of the suite pass with them.

## Earlier evidence

### Reproduction of the 19 executed failures
Each failing commit was checked out, the failing files run with the Node clock set to the run's own test time, then again with the two fixes. Before: the same failures and counts as GitHub, 19 of 19. After: 18 pass. #132 is the migration guard, which #135 corrects. Node 22.

### #230 commit `f2d30f79`
Node 26: typecheck and lint exit 0, build exit 0, tests 1,853 passed and 1 failed (the night-time finance test).

### Two UTC-date tests
`alumni-m33` and `hostel-m31-concurrency` failed at 01:05 IST before `77d421df` and passed after it.

### Lock-order test
Its negative control missed the deadlock once under load. The pause went from 0.15 s to 1.0 s; the assertion is unchanged.

### Never-run branch tips
61 tips: `tsc --noEmit` and the migration guard files passed (Node 22). Full suites, lint and build were not run.
