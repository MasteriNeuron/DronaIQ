# Module 27: Identity and Access Management (backend)

Branch `feat/m27-identity-access-claude`, built on `feat/m26-analytics-reporting-claude` (`b8b72062`). Pushed, **not merged, not deployed, migration not applied anywhere real.** Gemini Neon builds the screens.

## What was reused, what was added

Reused unchanged: Supabase Auth (credentials, sessions, MFA factors stay with the provider), `tenant_memberships` (one base role per person per school), the RBAC catalogue (`lib/auth/rbac.ts`, `roleCatalog.ts`, 66 designations), `requireTenantPermission` (memberships read fresh on every request), M28 campus scope (`membership_scopes`, `campus_scope_set_v1`, `campus_scope_clear_v1`, `campus_scope_state`, `campus_allows_user`) and M28 trusts, the existing invitation tables and routes, `private.audit`, `emit_domain_event`, `private.notify`. M3 students, M4 guardians and custody, the employee records and M18 delivery are not touched.

Added (migration `20261224000150_identity_access_m27.sql`, 87 migration versions, no collisions):
- 9 tables, all `iam_`-prefixed, RLS enabled and forced, service role only: `iam_events`, `iam_member_state`, `iam_extra_roles`, `iam_access_grants`, `iam_access_requests`, `iam_policy`, `iam_reviews`, `iam_review_items`, `iam_invite_campuses`.
- 31 public `iam_*_v1` functions plus private helpers, all `security definer`, `search_path = ''`, executable by the service role only.
- Two replaced functions: `accept_tenant_invitation` (now refuses a suspended or terminated account, applies the invitation's campuses, logs) and the RLS helpers `private.is_tenant_member` / `private.member_role_in` (now also honour active extra roles).
- TypeScript: `lib/modules/iam/{schemas,service,http,gate}.ts`, routes under `app/api/v1/iam/**`, cron `/api/cron/iam`, `getAssuranceLevel` in `lib/auth/session.ts`, and a small change to `requireTenantPermission` in `lib/api/v1.ts`.

Not built, on purpose: a new auth system, a second permission catalogue (no entry was added to `PERMISSIONS`), duplicate guardian, student, employee or campus records.

## Rules enforced in the database

| Rule | Where |
|---|---|
| Rank: super_admin 100, principal 80, trustee 60, admin_staff and accountant 50, teacher 30, parent and student 10. The actor must outrank the target and the new role. | `private.iam_target`, `iam_role_set_v1` |
| Nobody changes themselves. Only a super admin makes a principal. Staff and family roles cannot be swapped (use an extra role). | same |
| A narrowed person (a membership with a designation) cannot use the identity functions at all. | `private.iam_actor` |
| A campus-scoped administrator manages only people wholly inside their own campuses, cannot assign administrator roles, and cannot read the school-wide log. | `private.iam_covers` |
| Suspend and terminate act at once; terminate also ends extra roles, grants and open requests. A terminated person comes back only by an explicit reinstate. An invitation can never lift either. | `iam_member_status_v1`, `accept_tenant_invitation` |
| A school keeps at least one active administrator. | status and role functions |
| Extra roles: teacher, parent, student only, up to a year, honoured by RLS helpers and the app. | `iam_extra_role_*` |
| Temporary grants: 1 to 90 days (school policy default 30), never for `console:*`, `invites:manage` and the other non-delegable powers. | `private.iam_grantable` |
| Requests (extra role, campus, permission): requester or the subject cannot decide; decider must outrank and cover the subject; approval applies the change in the same transaction; max 5 open; expire after their window. | `iam_request_*` |
| Invitations: inviter must outrank the invited role, 30 days at most, campus scopes only for staff roles and only campuses the inviter covers. | `iam_invite_create_v1` |
| Concurrency: target rows are locked; `expected_role` turns a lost race into a 409. | all writers |
| Audit: `iam_events` is append-only (update, delete and truncate are refused; only the school's cascade delete removes rows). A trigger on `tenant_memberships` records every change, including direct database edits (`meta.path = 'direct'`, no actor). | triggers |

## Request-time behaviour (`lib/api/v1.ts` and `lib/modules/iam/gate.ts`)

- The base role is checked as before. Only when it denies, extra roles and live grants are read fresh from the database and may allow it. A suspension, termination, revoked grant or ended role therefore takes effect on the very next request.
- **MFA enforcement:** if the school's policy lists the person's role (or an extra role), the request needs an `aal2` sign-in, else `403 mfa_required`. The policy answer is remembered for 30 seconds per person. `GET /api/v1/iam/me` is exempt so the screen can show the state while a factor is being set up.
- A database without the identity functions (42883, PGRST202) has neither feature and behaves exactly as before; any other failure refuses the request.

## API for Gemini Neon

All routes: `/api/v1/iam/...`, JSON, same-origin writes, tenant from the session (header `x-tenant-id` only chooses between the user's own schools), plugin `core.rbac`. "Admin" routes need `invites:manage` in the app and are then limited by the database to the roles named below. "Self" routes need `notifications:read` or `portal:read` (every role). Errors: 401, 403 `forbidden` / `mfa_required`, 404, 409 `conflict`, 422 `invalid_value`, 429, all with a plain `{ "error": code }` body. No response ever carries a credential, token, session or auth secret.

| Method and path | Who | Request | Response |
|---|---|---|---|
| GET `/me` | everyone | none | `{ user_id, schools[{tenant_id,name,role,status,designation}], current{role,status,extra_roles[],grants[],mfa_required,designation,campus_scope{mode,campus_ids},pending_requests}, trusts[{trust_id,role,status}] }` |
| GET `/members` | super_admin, principal, admin_staff | query `role, status, campus_id, q, inactive_days, limit(≤200), offset` | `{ total, items[member] }` |
| GET `/members/{id}` | same | none | member plus `grants[]`, `pending_requests`, `history[]` (last 50 events) |
| GET `/members/{id}/effective` | same | none | `/me` shape for that person plus `explain[]` |
| POST `/members/{id}/status` | super_admin, principal | `{ action: suspend/reactivate/terminate/reinstate, reason }` | member |
| PUT `/members/{id}/role` | super_admin, principal | `{ role, designation?, reason, expected_role? }` | member |
| POST / DELETE `/members/{id}/extra-roles` | super_admin, principal | add `{ role, ends_at?, reason }`; remove `{ role, reason }` | member |
| PUT / DELETE `/members/{id}/scopes` | super_admin, principal | set `{ campus_id or null, designation?, reason }`; clear `{ campus_id, reason }` | member (through M28) |
| GET / POST `/requests` | everyone (own); admins also see those they may decide | POST `{ kind: extra_role, role, reason }`, `{ kind: campus_scope, campus_id, reason }` or `{ kind: permission, permission, days, reason }`; GET `status`, `mine=true` | request(s) |
| DELETE `/requests/{id}` | the requester | none | request |
| POST `/requests/{id}/decision` | super_admin, principal | `{ approve, note? }` | request |
| GET / POST `/grants` | super_admin, principal | POST `{ membership_id, permission, days, reason }`; GET `membership_id` | grant(s) |
| DELETE `/grants/{id}` | super_admin, principal | `{ reason }` | grant |
| GET / PUT `/policy` | GET super_admin, principal, trustee; PUT super_admin, principal | `{ mfa_required_roles[], inactive_days(14-730), max_grant_days(1-90), review_interval_days(30-730), expected_version? }` | policy with `version` |
| GET / POST `/reviews`, GET `/reviews/{id}`, POST `/reviews/{id}/items/{itemId}`, POST `/reviews/{id}/close` | super_admin, principal | start `{ title }`; decide `{ decision: keep/suspend, note? }` | review with `items[]` (snapshot, decision) |
| GET `/inactive` | super_admin, principal | `days?` | `{ days, items[member] }` |
| GET `/events` | school-wide super_admin, principal | `category, action, target_user_id, from, to, limit(≤500)` | `[{ id, at, category, action, actor_user_id, actor_role, target_user_id, target_membership_id, campus_id, before, after, meta }]` |
| POST `/api/v1/invitations` (existing) | `invites:manage`, rank checked in the database | adds optional `campus_ids[]` | unchanged (token returned once) |

Member item: `{ membership_id, user_id, role, status, designation, school_wide, campuses[], extra_roles[], person{type,name}, terminated_at, last_active_at }`.

Cron `/api/cron/iam` (hourly, same bearer secret as the others) expires requests, grants and extra roles. Add a row to the host's cron table like the reports one.

## The ten workflows

1. Invitation, onboarding, membership, role: invite (rank and campus rules) → accept (linked to the staff or guardian record, campus applied) → events written. PASS (PGlite, PG17).
2. Staff onboarding, campus, permission: invite with `campus_ids`, later grant or approved request. PASS.
3. Teacher, class and campus access: campus scope set through M28; `campus_allows_user` follows it. PASS. Class assignment itself stays with M8 academics.
4. Guardian login: invitation links the guardian record; scope `self_only`; no directory access. PASS. Which children a guardian sees is still decided by the M4 relationship tables, unchanged.
5. Student: `self_only`, no directory, log or policy. PASS.
6. Principal assignment: only a super admin can; school-wide scope stays. PASS.
7. Campus scope across modules: asserted against M28's own resolver. PASS. Individual module enforcement is M17/M28's tested work and not re-tested here.
8. Suspension, immediate loss: the RLS helper and the access context change on the next statement, from other connections too. PASS (PGlite, PG17).
9. Role change, no stale access: RLS helper, access context and request gate read live data. PASS.
10. Trust membership: M27 reports it in `/me` and gives it no school role; M28's `trust_access_v1` returns nothing without a valid grant. PASS for the no-grant case. A grant-backed reporting test belongs to M28 and was not repeated.

## Test results

| Check | Result |
|---|---|
| PGlite `tests/db/iam-m27.test.ts` (35 tests: directory, lifecycle, escalation, multi-role, campus, invitations, requests, grants, policy, reviews, immutable log, security events, direct DB access, workflows) | PASS |
| Real PostgreSQL 17, separate connections (`iam-m27-concurrency.pg.test.ts`, 7 tests: replay, lock-down, 8 racing role changes, double decision, cross-connection suspension, mixed races, double invitation accept, cross-school), run three times | PASS, 0 failures |
| Unit (`tests/unit/iam-m27.test.ts`, 9 tests: shapes, catalogue, gate, MFA) | PASS |
| Security guards (330 tenant-scoped tables, function grants) | PASS |
| `tsc --noEmit`, ESLint on changed files, migration version check (87) | PASS |
| Existing RBAC, invitation and sprint tests | PASS |
| Full suite | 5 failures, all among the 6 that fail identically on the untouched base `ffff4db6` (desk-modules SLA, hero-studio, site-nonce-navigation, 2 in site-phone-header; the base's seventh flaky one, a large refund, passed this run). No baseline test was edited. |
| `next build` (with the worktree-only scratch edit to the Turbopack root, reverted) | PASS |
| Hosted database, real Supabase MFA enrolment, browser click-through | EXTERNALLY UNVERIFIED / NOT RUN |

## Honest limits and open owner decisions

- **Overlap with `origin/feat/authz-v2` (PR #47, unmerged, its migrations 061/062 are in `pending/`).** It builds its own campuses, groups and approval tables that duplicate M28 and would collide if merged whole. M27 deliberately uses the `iam_` prefix and M28's campuses; merging authz-v2 later is an owner decision and needs an explicit reconciliation. Its lesson was applied: extra roles are honoured by the RLS helpers and the app, **not** by the roughly 385 older definer functions that check `membership.role` inline, so an extra role is not full equivalence in those. This is why extras are limited to teacher, parent and student and why privileged roles are never extra.
- **Sessions:** Supabase Admin cannot list or end a user's sessions without their token. What M27 guarantees is that a suspended or terminated person is refused on every request (memberships are read per request). Token expiry and provider sign-out remain the provider's.
- **MFA:** enforced by the app against the provider's assurance level; enrolment and challenge are the provider's client flows. The 30 second memory means a policy change reaches running servers within that time.
- Notifications are in-app only (`private.notify`); delivery belongs to M18.
- No separate "terminated" value exists in the membership enum; terminated is a suspended membership with `terminated_at`, so every existing check already refuses it.
- Last-administrator protection is in the identity functions, not a trigger, so direct database edits are logged but not blocked.
- Hosted deployment needs: apply the migration, add the cron row, and for MFA turn on the provider's TOTP factor.

Next module: **M29**.
