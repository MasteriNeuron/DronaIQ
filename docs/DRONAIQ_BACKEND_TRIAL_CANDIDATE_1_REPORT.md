# DronaIQ backend integration: Trial Candidate 1

## Candidate 1.2 summary (2026-12-24)

Branch `integration/dronaiq-backend-trial-candidate-1-2`, from 1.1 `92631eab` (unchanged). **Not a release candidate; no
production approval is implied.**

- **Fixed and tested:** M38 SLA seconds across midnight; campus boundary on welfare, guardian reads, certificates,
  attendance, homework, exam records, transport staff screens, receivables list, gate visitor lists, bulk import and
  writes naming a student; office receipt posting now off until a per-school cutover (1.1 posted it unconditionally);
  date-dependent complaints test; database teardown errors.
- **Merged:** S13 `f5e1d0bf`, M35 S15 `9b064836`.
- **Blocked:** unmodified production build (Google Fonts). Lint error remains until Neon's `b53e92d2` is merged.
- **Needs review:** accountant (`DRONAIQ_ACCOUNTING_POSTING_REVIEW.md`); legal and owner
  (`DRONAIQ_TENANT_OFFBOARDING_SPEC.md`); independent review of the campus guards.
- **Still incomplete:** open campus items (security review), 87 events without a handler (integration matrix), M35 to
  M11, M33 to M24 and M33 to M18 contracts, tenant offboarding.

Dated 2026-12-24. Branch `integration/dronaiq-backend-trial-candidate-1`.

**This is an integration experiment. It is not a release candidate and not approved for production.** S13 is still open,
several module contracts are missing and three tests fail. Nothing was merged to `main` or to the integration branch,
no PR was opened, nothing was deployed and no hosted migration or configuration was touched.

## 1. Starting point

- Start: `a9b0056a` (`feat/dronaiq-platform-assurance-claude-code`, the assurance fix). It remains an ancestor.
- First step: merged `integration/dronaiq-platform-hardening-claude` at `4bbab270` (`83d9333e`). That branch had moved
  from `7279c43f` and carries VS Code Claude's S13 work. It was not modified.

## 2. Integrated modules

| Batch | Module | Source branch head | Trial commit |
|---|---|---|---|
| 1 | M1 website | `dfc9a2f9` | `68984212` |
| 2 | M2 admissions CRM | `bbac61ca` | `0469029f` |
| 3 | M28 multi-campus HTTP layer | `fa3bad02` | `182cfb0c` |
| 4a | M9 examinations | `17d11af2` | `b14b01c7` |
| 4b | M10 results and report cards | `32984730` | `8224c0fd` |
| 5a | M11 fees and collections | `c65d9934` | `b87e80e9` |
| 5b | M12 finance and accounting | `3e1be785` | `5ae9c06e` |
| 5c | M13 HR and payroll | `6dfc474d` | `77eb335a` |
| 5d | M14 recruitment | `83811099` | `106c2c3a` |
| 6a | M15 transport (with `24b19385`, `e70021c5`) | `352617de` | `67c5fe8c` |
| 6b | M24 events and activities (with copilot `089935bd`) | `68f8f77e` | `de2ee12e` |

## 3. Already present, not merged again

M3 to M8 (from `main`), M16 to M23, M25 to M27, M29 to M38 backends, and the M28 database layer. Per-branch evidence:
`DRONAIQ_BACKEND_INTEGRATION_INVENTORY.md`.

## 4. Not integrated

| Branch | Why |
|---|---|
| `feat/authz-v2` (`54c14ace`, PR #47) | A second authorization engine that competes with the current one. Owner decision. |
| Module `*-frontend` branches | Out of scope. They add no backend code that the trial lacks. |
| `feat/m35-extended-day-clubs-neon` (`68419cbe`) | Frontend: admin page guards and CSP fixes. Gemini Neon's. |
| `feat/link-only-auth`, `feat/rbac-step1` | Superseded, or already in `main`. |

No backend code exists on any remote module branch beyond what the trial now holds.

## 5. Conflict and integration decisions

- Role permissions, plugin registry, event wiring, cron and storage helpers were combined as unions. A cumulative check
  (baseline plus each branch's additions) matches the result for every role. One resolution had dropped teacher
  permissions (`results:submit`, `results:moderate`); it was caught and restored before the commit.
- Management roles gained `fees:read` and `fees:collect` (M11) and the M24 registration and check-in permissions.
- Pinned baselines (RBAC fingerprints, migration guard counts, plugin list) were re-pinned after review.
- M26's events report now expects M24 to be present, with a test for the case where it is absent.
- M25 `lib/modules/documents/storage.ts`: a type-only rename to clear a false positive in M1's source guard.
- The assurance media key guard moved from `000360` to `000390` (Candidate 1.1), because the two S13 migrations hold `000360` and `000370`.
- **Security fix `20261231000380`:** M19's redefinition of `transport_parent_summary` had removed M15's guardian check,
  so a custody-blocked, suspended or disputed guardian still received route and school notices. A regression test
  failed before the fix and passes after it. The integration baseline has the same defect.

## 6. Migrations and PostgreSQL

151 files. Fresh build and both upgrade paths pass with identical catalogs. Details and recovery notes:
`DRONAIQ_BACKEND_INTEGRATION_MIGRATION_REPORT.md`.

## 7. API and cross-module contracts

All 351 new route files are guarded: school permission and plugin (`tenantRoute`), trust access, platform admin, cron
secret, GPS device credential, one-time token, or public rate limit.

| Contract | Result |
|---|---|
| M4 custody with M19, M21, M35 | Holds. M35 pickup uses the M4 decision function; the M15/M19 gap is fixed (section 5). |
| M8 attendance and M35 session attendance | Separate records; M35 does not write M8 attendance. |
| M11 collections and M12 accounting | **Gap.** Online payments post through the existing handler. Offline M11 collections never post: `postM11FeeEventToLedger` has no caller. Wiring it needs care to avoid double posting. |
| M13, M15 and M17 sources into M12 | Accepted by the schema; no M13 or M15 caller was found. |
| M18 outbox | M24 events are handled. About 44 new event types (exams, recruitment, website, admissions, finance, HR, transport, payroll) have no handler, so they send no notifications. |
| M22 medical privacy | The new modules add no reference to medical, welfare or safeguarding tables. |
| M24 and M35 clubs; M24 fees | Schema compatible; the M24 fee request calls an existing function. |
| M25 documents with M34, M37, M38 | Existing boundary suites pass. New certificate, library and card-photo storage keys are not covered by the read-URL guard. |
| M27 permissions | Enforced by the route wrappers above. |
| M28 campus scope | **Gap.** The M9 to M15 database functions are largely not campus-scoped (found by searching the SQL, not tested through the API). M24 and the M26 events report are campus-aware. |
| M29 workflows | **Not used** by the newly merged modules; they run their own approval steps. |
| M30 integrations | New modules add no direct provider calls except a CDN cache purge in website publishing, which does not go through M30. |
| M34 confidentiality, M38 internal notes | Existing suites pass. |
| Missing contracts | M35 billing with M11; M33 RSVP with M24; M33 consent with M18. No stand-ins were added. |

## 8. Security findings

The restricted-document signed-URL fix and its access logging from `a9b0056a` are preserved. Database-wide properties are
in the migration report (no table without forced RLS, no `anon` grants, no unpinned security-definer function).
Open findings are in section 10.

## 9. Test, type, lint and build results

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | clean |
| ESLint | `npm run lint` | 1 error, 28 warnings. Same totals as the baseline; the error is in `app/portal/teacher/student-details/page.tsx`. |
| Full suite | `npx vitest run` | **5,024 passed, 3 failed, 285 skipped** (5,312) |
| Real PostgreSQL suites | `*_PG_URL=... npx vitest run <30 files> --no-file-parallelism` | 238 passed, 0 failed, 1 skipped |
| Security suites | `npx vitest run tests/security` | 817 passed |
| Build | `npm run build` | passes, **with two local changes**: Google fonts swapped for a local font (no network access to them here; file restored) and `NODE_OPTIONS` unset. The unmodified build was not completed here. |

**CI did not run.** GitHub's `Verify branch` run on the pushed branch shows as failed because the job was never
started: GitHub reports that recent account payments have failed or the spending limit must be raised. So CI has
verified nothing here, including an unmodified build.

Earlier baseline report: 4,085 passed, 3 failed, 200 skipped. The counts are not directly comparable, since this branch
has far more tests.

The 3 failures also fail on `4bbab270`:

| Test | Cause |
|---|---|
| `tests/unit/admin-core.test.ts`, console access check | M35 admin pages have no server guard. Passes at `68419cbe`. |
| `tests/unit/site.test.ts`, inline styles | M35 pages use `style` attributes, which the CSP blocks. Passes at `68419cbe`. |
| `tests/desk-modules-services.test.ts`, overdue complaints | Date-dependent test: the insert leaves `created_at` to the fake database's real clock. |

Separate concurrency scripts (`tests/db/*.pg.mjs`):

| Script | Result |
|---|---|
| module11, module25 | pass |
| module15-concurrency | 5 of 5 |
| module15-remediation | 37 of 38. Tenant deletion is rejected by an M35 append-only trigger (38 of 38 on the M15 branch alone). |
| module13 | concurrency checks pass, then cleanup cannot delete the tenant (`hr_loan_repayments` is append-only). Same on the M13 branch. |
| module10, module12 | **not run**: they skip without fixtures |
| module15 guardian scripts | not applicable: written for a database without M4 |

## 10. Remaining defects

**P0/P1, release blockers**
- S13 (VS Code Claude): the export fix is in; student detail, guardian list and enrolment reads are still school-wide.

**P1**
- `transport_parent_summary` custody gap on `integration/dronaiq-platform-hardening-claude` (fixed only here).
- M35 admin pages lack server guards until Gemini Neon's `68419cbe` is integrated.
- Offline fee collections do not reach accounting.
- M9 to M15 campus scoping, before any multi-campus school uses them.

**P2**
- `20261219000047` invents an approver UUID for existing events without a creator.
- No tenant can be deleted, even an empty one (`ext_programme_versions` statement trigger, present on the baseline).
  HR append-only tables also block it once they hold rows. This affects offboarding and data erasure.
- New event types without notification handlers.
- Storage keys outside the read-URL guard.
- M4 contact-change codes are queued with no worker to send them.
- M35 pages render without their inline styles under the CSP until `68419cbe` is in.

**P3**
- Date-dependent complaints test; pre-existing lint error.
- The recruitment offer-response rate limit is per server instance.
- New modules do not use the M29 workflow engine.

**Needs checking**
- M2 creates students at admissions handoff; confirm they get a campus placement that S13 scoping expects.

## 11. Next steps for frontend integration

1. Decide on `20261219000047`'s approver backfill and apply `000380` to the integration branch.
2. VS Code Claude finishes S13; merge it here and rerun the suite.
3. Merge Gemini Neon's `68419cbe` first; it should clear two of the three failures.
4. Merge the other frontend branches in module order (M1 to M38), running typecheck, tests and build after each batch.
   Their backends are already here, so keep this branch's version of any backend file they touch.
5. Wire the missing contracts (M11 to M12, M35 billing, M33) as separate, reviewed changes.
6. Fix GitHub Actions billing and rerun `Verify branch`.
7. Confirm the unmodified build passes there, then a staging rehearsal on a copy of production.

## Candidate 1.1 (branch `integration/dronaiq-backend-trial-candidate-1-1`)

Not a production approval. Numbers and migration versions in the sections above describe Candidate 1.

| Item | State |
|---|---|
| S13 (`7b8ec6da`), M35 guard and CSP fixes (`68419cbe`), transport guardian fix (`000380`) | merged, tested |
| M35 S15 frontend `9b064836` | **blocked**: the commit is not on the remote |
| M24 legacy approval attribution | fixed, tested |
| Campus scope for student-linked M9, M10, M11, M15 routes | fixed at route level, tested; unscoped paths listed in the security review |
| Office receipts, reversals and gateway refunds posted to M12 | fixed, tested with limits below |
| Admission, exam schedule, results-ready and transport seat notices | added, tested except the exam audience with real schedule data |
| Contact verification marked delivered too early | not a defect: rows stay queued until M18 reports |
| Private files signable by key | fixed, tested |
| Tenant deletion and erasure | designed, **not implemented** |

**Accounting limits (decide before any deployment).** Fee demands, waivers and adjustments post nothing, so the Fees Receivable balance is not meaningful. If accountants already journal office receipts by hand, set a cutover date or they will be counted twice. Events processed before this change are not backfilled. Cheques post when recorded, before clearance. UPI QR office collections go to gateway clearing. A reversal of a receipt taken before deployment dead-letters for manual review. A gateway refund does not reverse the M11 fee ledger. The Supabase ledger reader is not exercised by tests (tests use SQL readers).

**M18 events still without a handler** (they stay pending): `admission.handoff.requested`, `admission.offer.made` (queued through admissions' own outbox), `campus.*`, the other `examination.*` events, `family.*`, `hr.fnf.finalized`, `hr.reimbursement.approved`, `iam.membership_*`, `integration.*`, `recruitment.*`, `transport.charge_schedule.published`, `website.page.approved` and `.submitted`.

**Missing contracts:** M35 billing with M11, M33 RSVP with M24, M33 consent with M18. M2 creates students at handoff; their campus placement needs checking.

**Needs independent review:** the campus guards, the accounting posting rules (by an accountant), `000400`, `000440` and the erasure design.
