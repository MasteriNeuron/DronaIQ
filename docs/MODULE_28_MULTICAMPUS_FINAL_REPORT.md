# Module 28 — Multi-Campus & Trust Management: final report

Branch `feat/m28-multicampus-claude`, built on `origin/feat/m1-website-backend` at `dfc9a2f`.
Ancestry checked: `dfc9a2f` descends from `origin/main` (`09fc27d`). The stale `9756769` is not an ancestor and was not used.
Scope: backend only. No frontend, no production or hosted Supabase, no deployment, no PR, no merge.
All data in tests is synthetic.

**Verdict: BACKEND COMPLETE** for the scope below. The limits in section 9 are stated, not hidden. Section 10 lists what could not be verified here.

---

## 1. Gap matrix (what existed at `dfc9a2f`)

| Area | Found | Action |
|---|---|---|
| Tenant boundary | `tenants` + `tenant_memberships`, forced RLS everywhere | Kept. A school stays the tenant. |
| RBAC v2 | `lib/auth/rbac.ts`, `roleCatalog.ts`, `canAs` | Reused. Four `campus:*` permissions added. |
| `membership_scopes` (migration 055) | `kind` includes `campus`, `ref_id`, `ref_label`. Nothing enforced it. | Reused. Gained `designation` and a guard trigger. |
| Roles of the "group" tier | Listed as non-assignable placeholders | Left as is. Trust roles live in their own table. |
| Campus entity | None. No `campuses` table. | Added. |
| Trust or group | None | Added. |
| Free-text `campus_code` | Not in this baseline. In M10, M11, M12, M13, M15 and M25 on other branches. | Mapping path built (section 5). Those modules were not touched. |
| Maker-checker | Not for campus or trust changes | Added. |
| Audit | Generic only | Added an append-only audit table. |

## 2. What was built

**Migrations**
- `20261219028001_multicampus_foundation.sql`
- `20261219028002_trust_hierarchy_and_group_reporting.sql`

**School side.** Tables: `campuses`, `campus_code_aliases`, `tenant_campus_settings`, `student_campus_placements`, `campus_change_requests`, `multicampus_audit_events`.
- Lifecycle: draft → active ⇄ suspended, draft → closed. Closing a campus that is in use goes through a request. The primary campus can't be suspended or closed.
- One primary campus per school (partial unique index).
- Scope semantics on `membership_scopes` (kind `campus`):
  - `'*'` row = school-wide.
  - Specific campus rows = scoped to those campuses.
  - Only a legacy text label = **unresolved, fails closed**.
  - `strict_scope` on and no explicit row = no access.
  - `'*'` and specific rows are mutually exclusive.
  - A user cannot change their own scope.
  - Clearing the last campus row would silently widen access, so it is refused in non-strict mode.
- Maker-checker: kinds `staff_reassign`, `student_transfer`, `campus_close`, `strict_scope`. Four-eyes constraint, one pending request per target, 14-day expiry. The approver must be a different school-wide principal.

**Trust side.** Tables: `trusts`, `trust_memberships` (owner, admin, analyst), `trust_schools`, `trust_access_grants`, `trust_change_requests`.
- A trust sits above schools. Being a trust member opens **no** school data.
- A school link is proposed by the trust and accepted by the school (four-eyes).
- Data access needs a **grant issued by the school**: level `school_summary` or `campus_summary`, an optional campus list, an expiry of at most 365 days. Revocable at any time.
- Reports are aggregates only. Small groups are suppressed (`min_cell_size`, default 10, floor 5). Suppressed schools are left out of totals, so totals can't be used to back-compute them.
- Benchmarks: `school_benchmark_v1` returns own value plus the peer median, and only if the trust opted in and at least 5 peers exist. Peer names and peer values are never returned.
- Every trust report read is audited.

**Reports and alerts** (all evidence-backed from the school's own tables): campus report, campus comparison, trust report, benchmark, quality alerts.
Alert codes: NO_PRIMARY_CAMPUS, CAMPUS_HAS_NO_LEAD, UNPLACED_STUDENTS, PLACEMENT_ON_INACTIVE_CAMPUS, OVER_CAPACITY, LEGACY_CAMPUS_SCOPE_UNMAPPED, UNMAPPED_LEGACY_CAMPUS_CODE, TRUST_GRANT_EXPIRING, STRICT_SCOPE_WITHOUT_SCHOOL_WIDE_PRINCIPAL, REQUEST_PENDING_TOO_LONG.

**TypeScript**
- `lib/modules/multicampus/contract.ts`: versioned contract `1.0.0`, types, `resolveCampusCode`.
- `lib/modules/multicampus/access.ts`: reusable helpers `getCampusAccess`, `canReadCampus`, `canWriteCampus`, `assertCampusRead/Write`, `campusFilter`, `isSchoolWide`, `canAtCampus`. Access is read from the database on every call and never cached.
- `lib/modules/multicampus/service.ts`: strict zod schemas and two services (school, trust).
- `lib/api/trust.ts`: `trustRoute` wrapper for trust routes.
- 26 route files under `app/api/v1/multicampus/**`, `app/api/v1/trust/**`, `app/api/v1/hq/trusts/**`.
- `core.multicampus` plugin registered.
- Existing files changed: `rbac.ts` (4 permissions), `roleCatalog.ts` (`campus:manage` and `campus:approve` are principal-final, so vice principals don't inherit them), `registry.ts`, `v1.ts`, three test guards, `harness.ts` (export only).

## 3. Security model

- Every new table has RLS enabled and forced, with an explicit `revoke all` from public, anon, authenticated and service_role.
- Only `campuses` and `student_campus_placements` have read policies, narrowed by `private.campus_scope_allows`. Everything else is server-only.
- All RPCs are `security definer`, `search_path=''`, executable by `service_role` only. `auth.uid()` is always wrapped in a select.
- Schools keep ownership of their records. A trust can see only what a school granted and only as aggregates.
- Trust routes must use `trustRoute` and may not use `tenantRoute` or the admin client. A guard test enforces this.

## 4. Concurrency design

Advisory locks are keyed per tenant (`mc-campus:`, `mc-placement:`). `private.mc_campus_open_locked` takes `FOR SHARE` on the campus row. The scope guard trigger, `student_placement_assign_v1` and the staff and student request decisions all call it, so a campus close can't interleave with a scope or placement write.

## 5. `campus_code` migration path (no silent replacement)

- `campus_resolve_code_v1` resolves in this order: exact campus code, then alias, then `''` to the primary campus. It never guesses. Unknown codes return unresolved.
- `campus_legacy_code_audit_v1` scans every public table that has both `tenant_id` and `campus_code` and reports unmapped values. Verified on real PostgreSQL with other modules' migrations loaded (21 such tables with M25, 14 with M24; none on this baseline alone).
- `resolveCampusCode` in TypeScript is a twin of the SQL, with a parity test.
- Other modules' columns and APIs were not changed. Adopting `private.campus_scope_allows` in their RLS, and adding `campus_id` columns, is for the central integration phase.

## 6. Bugs found by my own tests and fixed

1. **SQL null logic let non-members through.** `not (a or null)` is null, so `trust_school_propose_v1`, `trust_school_unlink_v1` and `trust_grant_revoke_v1` allowed users who were not trust members. Found by the trust tests. Fixed with `coalesce(...)`.
2. **Close vs scope/placement race.** A campus could be closed while a scope or placement was being written. Fixed with the shared lock. The real-PostgreSQL tests below prove the fix and fail without it.
3. A repeated domain-event key dropped an event after draft → active → suspended → active. Now uses `gen_random_uuid()`.
4. `campus_quality_alerts_v1` had unnamed UNION columns.
5. The trust report listed draft campuses and distorted capacity. Now only active and suspended campuses count.
6. `vice_principal` inherited `campus:manage`. Fixed in `PRINCIPAL_FINAL`.
7. Process notes: shell quoting corrupted two SQL appends (rewritten from files). I once left a placeholder test and a wrong `OVER_CAPACITY` expectation; both were corrected before this report. Unused imports in generated routes were removed.

## 7. Evidence (PASS / FAIL / NOT RUN / EXTERNALLY UNVERIFIED)

| Check | Result |
|---|---|
| Baseline ancestry | PASS |
| Migration version and object-name collision scan, local worktrees and all remote branches | PASS (no collisions from M28; pre-existing duplicate `…047/048/049` between M24 and M25, not mine) |
| Migration replay, PGlite, baseline + M28 | PASS |
| Migration replay, real PostgreSQL 17.12, baseline + M28 | PASS (37 `campus_*`/`trust_*` v1 functions, forced RLS on 11/11 tables) |
| Replay, real PostgreSQL, with M4, M9–M16, M18 and M25 | PASS (98 files, no duplicate versions) |
| Replay, real PostgreSQL, with M4, M9–M16, M18 and M24 | PASS (97 files). M24 and M25 cannot be loaded together; they collide with each other at `…047`. |
| `tests/db/multicampus.test.ts` (isolation, scopes, lifecycle, maker-checker, legacy mapping, reports, alerts) | PASS 33/33 |
| `tests/db/multicampus-trust.test.ts` (trust isolation, grants, suppression, benchmark, audit) | PASS 22/22 |
| `tests/db/multicampus-contract.test.ts` (contract, pinned RBAC baseline hashes) | PASS 11/11 |
| `tests/unit/multicampus-http.test.ts` (real routes → service → SQL) | PASS 12/12 |
| `tests/db/multicampus-concurrency.pg.test.ts` on real PostgreSQL | PASS 12/12 |
| Negative control: close-vs-scope lock removed | FAIL as expected ("the close must wait for the open scope change"), then the lock was restored and the suite passed again |
| Existing RBAC regression (`rbac-catalog`, `roles-access`, pinned per-role grant hashes) | PASS |
| `tsc --noEmit` | PASS |
| ESLint on everything M28 touched, `--max-warnings 0` | PASS |
| ESLint whole repo | 13 warnings, all in files M28 did not touch (aira, site preview); present on the baseline |
| Full vitest suite | 2143 passed, 12 skipped, **4 failed**. The 4 are CSS and website tests (`hero-studio`, `site-nonce-navigation`, `site-phone-header` ×2). The same 4 fail on a clean checkout of `dfc9a2f`. NOT caused by M28. |
| Concurrency suite in default CI | NOT RUN by default. It only runs when `MC_PG_URL` is set. It was run here against a disposable local PostgreSQL. |

Counts: 78 PGlite tests + 12 real-PostgreSQL tests are new for M28.

## 8. Cross-module compatibility

No existing table, column or API was changed. `membership_scopes` gained one nullable column. Existing school-wide behaviour is unchanged unless a school turns `strict_scope` on or adds campus rows.

## 9. Known limits (not defects, but you should know)

- Attendance and fee figures are attributed to the student's **current** placement, not the placement at the time of the event.
- A school with a single principal can't approve its own requests (four-eyes). It needs a second school-wide principal. An alert flags schools in this state.
- The last-owner protection in `trust_request_decide_v1` is defence in depth, not a primary control.
- Benchmark differencing is mitigated (minimum 5 peers, trust opt-in, no peer values), not eliminated for adversarial repeated queries by a trust that also owns the peer data.
- No frontend was built.
- Other modules' RLS does not yet use the campus helpers. That is the central integration phase.

## 10. Not verified / external

- Hosted Supabase behaviour (no hosted access was used or available). EXTERNALLY UNVERIFIED.
- Real notifications or any outside integration: none exist in M28, nothing is mocked as real.
- Load and performance at large school counts: NOT RUN.

## 11. Next steps for approval (none were taken)

Open a PR, run the migrations on a staging Supabase, and schedule the central integration phase for the `campus_code` modules. Each needs your approval.
