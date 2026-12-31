# Module 28 — Multi-Campus & Trust Management: final report (with audit remediation)

Branch `feat/m28-multicampus-claude`, built on `origin/feat/m1-website-backend` at `dfc9a2f` (ancestry verified; the stale `9756769` is not an ancestor).
Original delivery: `450c948`. Remediation of the independent acceptance audit: this revision (migration `…028003`).
Scope: backend only. No frontend, no production or hosted Supabase, no deployment, no PR, no merge. All data is synthetic.

## Status

**BACKEND COMPLETE for Module 28's own surface. NOT fully accepted.**

- The independent audit (`MODULE_28_INDEPENDENT_ACCEPTANCE_AUDIT.md`) returned ACCEPTED WITH CONDITIONS. That audit was run by the same assistant that wrote the module, so it is not independent.
- The remediation below has been verified by its author only. **An independent reviewer must verify it before the module is called fully accepted.** The author does not give the final acceptance verdict.
- Campus isolation is **not enforced in any other module** (see `docs/MODULE_28_CAMPUS_ENFORCEMENT_GAP_MATRIX.md`). M28 is the authority; the other 37 modules are not integrated.

## 1. What the module does (unchanged design, see the audit for review)

School = tenant, always. A campus is a branch of one school. Scoped memberships reuse `membership_scopes` and RBAC v2. Student placements are date ranges. Maker-checker for staff reassignment, student transfer, campus closure and strict scope. A trust sits above schools; being a trust member opens no data; a school issues expiring, revocable, audited grants; trust reports are aggregates with small-group suppression. A `campus_code` resolver and a scan function give the free-text codes of other modules a migration path without changing them.

## 2. Remediation checklist (each audit finding and its resolution)

| Finding | Severity | Resolution | Evidence |
|---|---|---|---|
| **H1** Campus scope not enforced elsewhere | High | Not fixable inside this branch by design (no other module may be touched). Resolved by stating it, and by a 38-module matrix measured on a real combined replay: 0 policies outside M28 mention campus, 0 other tables have `campus_id`, 21 tables (14 with M24) have free-text `campus_code`. | `docs/MODULE_28_CAMPUS_ENFORCEMENT_GAP_MATRIX.md`; test "the 38-module gap matrix exists" |
| **H2** Campus figures wrong after a transfer | High | Attribution is by date. Students: the placement covering the as-of day. Attendance: the campus the student was at **on each day**. Invoices: the campus at the **invoice date** (else the last campus before it, else the first campus ever); never the current campus. Future-dated placements do not exist until their day. A transfer cannot be decided before a pending future-dated one, and a campus cannot close while a student is due to leave or arrive. | 4 tests in "H2" |
| **M1** Suppressed campus recoverable by subtraction | Medium | Complementary suppression: cells below the minimum (campuses, plus the unplaced remainder) are folded with the next-smallest cells until the folded group itself reaches the minimum; only its size is shown, and folded campuses are not named. Two grants of one trust for one school may not differ by a group below the minimum (both are withheld). | 5 tests in "M1", incl. a 30-case randomised check |
| **M2** Peer benchmark used non-consenting schools; median could be exact | Medium | Every school must opt in (default off, principal only, audited). Only opted-in peers count; at least 5 are needed. The median is banded (nearest 5 points; ratio to a whole number). A scoped viewer's school median now needs 5 active campuses and is banded. | 2 tests in "M2" |
| **M3** Trust reads invisible to the school | Medium | Every school read by a trust (report or benchmark) writes an append-only event on the school's own trail: trust, user, grant, level, campus scope, report kind, whether the row was withheld, time. Expired, revoked and suspended-school attempts by a member are recorded as denied (once per day and reason). A non-member is refused with 42501 and leaves nothing (no school is involved). No figures or student data are in the trail. | 6 tests in "M3" + 2 HTTP tests |
| **L1** Proposal squatting, link-state oracle | Low | One neutral refusal (`school_unavailable`) for unknown, suspended, already linked and already proposed; proposals lapse after 14 days; at most 25 open per trust. | 2 tests; 1 real-PostgreSQL race test |
| **L2** Alias/code collision, silent re-point | Low | An alias can never equal a campus code and a code can never equal an alias (checked under the same lock). Re-pointing an alias records the previous campus in the audit event. | 1 test; 1 real-PostgreSQL race test |
| **L3** Unplaced students in no figure | Low | School totals include them; they are their own bucket in the school report and a cell in the suppression logic. The trust school row does not expose their count. | tests in "M1" and "L1-L3" |
| **L4** Two sources of truth for invoice campus (M11 `campus_code`) | Low | **Deferred.** M11's column is not in this baseline. M28 attributes by placement and invoice date; reconciling with `student_invoices.campus_code` is an integration task for M11. Affected workflow: campus fee reports. Owner: central integration, M11 agent. |
| **L5** No queryable scope history | Low | **Deferred.** History exists in the append-only audit events (`campus.scope_set`, `campus.scope_cleared`, request events) but not as a table. Affected: "who could see campus X on date D" questions. Owner: M28 follow-up if a customer needs it. |
| **L6** A grant is issued by one principal | Low | **Kept by decision.** The school owns the data; a grant is expiring, revocable, audited and visible to the school. Four-eyes would be a policy choice for the school, not a defect. |
| Info: four full-suite failures | Info | **Investigated, not assumed.** See section 5. | evidence in section 5 |

All five acceptance conditions of the audit are covered: (1) documented and measured, not claimed; (2) H2; (3) M1; (4) M2; (5) M3.

## 3. Changed files and migrations

Migrations (additive; the two earlier ones are unchanged):
- `20261219028001_multicampus_foundation.sql`, `20261219028002_trust_hierarchy_and_group_reporting.sql` (as delivered)
- **`20261219028003_multicampus_audit_remediation.sql`**: new helpers `mc_campus_on`, `mc_invoice_campus`, `unplaced_metrics`, `mc_band`, `mc_group_cells`, `mc_grants_overlap_safe`, `mc_audit_trust_read`, `mc_audit_trust_denied`; `create or replace` of `campus_metrics`, `school_rollup`, `campus_report_v1`, `campus_comparison_v1`, `campus_quality_alerts_v1`, `campus_create_v1`, `campus_alias_set_v1`, `campus_request_decide_v1`, `trust_report_v1`, `trust_benchmark_v1`, `school_benchmark_v1`, `trust_school_propose_v1`; **`trust_access_v1` is dropped and recreated** (its result gains `grant_id`; nothing outside M28 calls it); new `campus_benchmark_optin_set_v1`, `trust_access_audit_list_v1`; column `tenant_campus_settings.benchmark_opt_in`; index on placements. No table of another module is touched (a test checks this).

TypeScript: `contract.ts` (contract **1.1.0**, additive; event payloads stay at 1.0.0 via `MULTICAMPUS_EVENT_CONTRACT_VERSION`), `service.ts` (`benchmarkOptIn`, `trustAccessLog`), routes `POST /api/v1/multicampus/trust/benchmark` and `GET /api/v1/multicampus/trust/access-log`.

Documents: this report; `docs/MODULE_28_CAMPUS_ENFORCEMENT_GAP_MATRIX.md`.

Tests: new `tests/db/multicampus-remediation.test.ts` (27); changed `multicampus.test.ts`, `multicampus-trust.test.ts`, `multicampus-contract.test.ts`, `multicampus-fixture.ts` (invoices now carry an explicit issue date), `multicampus-http.test.ts` (+2), `multicampus-concurrency.pg.test.ts` (+3).

Behaviour changes callers should know about (all intended): school totals now include unplaced students; the trust "campuses" list may be a single suppressed group; proposals to an unavailable school return `P0409`; peer benchmarking needs the school's own opt-in; medians are banded.

## 4. Test evidence (PASS / FAIL / NOT RUN / EXTERNALLY UNVERIFIED)

Disposable PostgreSQL 17.12 (port 54430) and PGlite; synthetic data only.

| Check | Result |
|---|---|
| M28 PGlite suites: `multicampus` 33, `multicampus-trust` 22, `multicampus-contract` 11, `multicampus-http` 14, `multicampus-remediation` 27 | PASS 107/107 |
| Real-PostgreSQL concurrency (`MC_PG_URL`): original 12 + 3 new (two trusts proposing one school; alias vs campus code; reports racing a revocation, trail = reads seen) | PASS 15/15 |
| Negative control, remediation tests with migration 028003 removed | 20 of 27 FAIL as expected (the 7 that pass do not depend on it) |
| Negative control, close-vs-scope lock removed (earlier run, original delivery) | FAIL as expected |
| Negative control, alias-lock removed | FAILED in 1 of 3 runs (timing-dependent); with the lock 5 of 5 runs pass |
| Historical attribution: immediate and future-dated transfers, invoice before first placement, never-placed student | PASS |
| Small-campus subtraction, overlapping grants, time-period (5 dates after transfers), repeated queries, 30 randomised distributions | PASS |
| Trust-read audit: success, withheld, denied (expired, revoked, suspended), non-member, other school, immutability | PASS |
| Existing RBAC regression (pinned per-role grant hashes), migrations guard, api-v1 guard | PASS |
| Migration replay, real PostgreSQL: baseline + M28 (70 files); + M4, M9–M16, M18, **M25** (99); + M4, M9–M16, M18, **M24** (98) | PASS ×3; no duplicate versions; forced RLS on 11/11 M28 tables; 39 M28 functions |
| M24 and M25 together | NOT POSSIBLE: both use `…047` (pre-existing, not M28) |
| `tsc --noEmit` | PASS |
| ESLint `--max-warnings 0` on `lib`, M28 `app/api` trees and `tests` | PASS |
| ESLint whole repository | 13 warnings in aira/site files M28 did not touch (present on the baseline) |
| Full vitest suite (default environment) | 2172 passed, 15 skipped (the real-PostgreSQL suite, by design), **4 failed** (section 5) |
| M16, M12, M13, M15 database tests with M28 | NOT RUN. Only schema replay was done; other modules' own suites were not executed against M28. |
| Load and performance | NOT RUN |
| Hosted Supabase | NOT USED / EXTERNALLY UNVERIFIED |

## 5. The four full-suite failures (investigated)

All four also fail on an untouched checkout of `dfc9a2f`. Both causes are properties of this Windows machine, shown by experiment:

| Checkout of the M28 commit | `python3` | Result |
|---|---|---|
| CRLF (`core.autocrlf=true`, the default here) | Microsoft Store stub | 4 fail (the default run reported above) |
| CRLF | real Python 3.11 first on PATH | `hero-studio` passes (8/8); the 3 CSS tests still fail |
| LF (`core.autocrlf=false`) | real Python 3.11 | the 3 CSS tests pass (`site-nonce-navigation`, `site-phone-header`); `hero-studio` fails |

- `site-nonce-navigation` (1) and `site-phone-header` (2) match CSS with `\n`, so they fail on CRLF files and pass on LF files.
- `hero-studio` (1) runs `python3 scripts/site/hero-studio-css.py` and compares its output with the committed file: the Store stub cannot run it, and a real Windows Python writes CRLF, which differs from an LF file.

So on this machine **no combination passes all four**, and each is explained by line endings or the missing Python, not by M28 (they fail identically on `dfc9a2f`). A Linux run (LF files, `python3` writing LF) is the expected clean case but was **NOT RUN here (EXTERNALLY UNVERIFIED)**. In the default environment the suite is reported as 4 failed.

## 6. Security model (summary)

Forced RLS on every M28 table with explicit revokes; only `campuses` and `student_campus_placements` have read policies narrowed by scope; everything else is server-only. All RPCs are `security definer`, empty `search_path`, `service_role` only. Trust routes use `trustRoute`; trust time is always server time (the route cannot choose the as-of date). Grants: school-issued, at most 365 days, revocable, die with the link, the trust member or the school's suspension.

## 7. Remaining limitations

- **No campus enforcement outside M28** (H1, 37 other modules). Not claimed.
- Differencing across **time** is limited, not eliminated: a member who stores snapshots can still see how the folded group as a whole changes. Mitigated by server-chosen time, the group floor and the overlap rule; no noise is added.
- Collusion between trust members is limited to what the overlap rule catches (grants of one trust for one school).
- Payments have no separate table in this baseline: collected and outstanding amounts follow the invoice's campus, not the payment date. M11 owns payments.
- A backdated transfer re-attributes the days since its effective date (intended: it is a correction), and is audited.
- A school with a single school-wide principal still cannot approve its own requests.
- Invoice campus uses `created_at` as the transaction date because the baseline has no separate issue date.
- L4 and L5 deferred (section 2).
- No frontend; no production migration; M2 and `feat/authz-v2` were not in the replay set.

## 8. Handover

Push to the same branch only. No merge, PR, deployment or production change. **Next step: independent review** of this remediation (the earlier "independent" audit shared its author).
