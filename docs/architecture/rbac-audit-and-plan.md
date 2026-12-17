# Roles, permissions and tenant isolation: audit and plan (17 Dec 2026)

Audit of the code on `main` (`5b9a73e`) and the production database, against the owner's brief "Enterprise
multi-tenant RBAC and complete role hierarchy". Labels: OBSERVED (seen in code or database), INFERRED, PROPOSED.

## 1. What already exists (keep and build on it)

| Area | State | Where |
|---|---|---|
| Tenancy | OBSERVED. One shared database; `tenants` is the root; 207 tables, all with RLS on (199 with policies; the 8 without are server-only and deny every client, which is correct). Every school table has `tenant_id` except platform tables. | `supabase/migrations` |
| Membership | OBSERVED. `tenant_memberships (user_id, tenant_id, role, status)`, one role per row, many schools per user. Roles: `super_admin, trustee, principal, admin_staff, accountant, teacher, parent, student`. Production today: 6 active principals, nothing else. | migration 001, 021 |
| Database check | OBSERVED. `private.is_tenant_member(tenant, roles[])` used by RLS; 385 `security definer` functions re-check role and tenant. | migrations |
| Permission engine 1 | OBSERVED. `lib/auth/rbac.ts`: 8 roles × ~150 permissions (`exams:publish`, `finance:period_close`…), `assertPermission`, teacher-scoped reads. Used by the `/api/v1` routes (`tenantRoute`). | `lib/auth/rbac.ts`, `lib/api/v1` |
| Permission engine 2 | OBSERVED. `lib/admin/roles.ts`: 5 console roles × 16 "capabilities" (`fees.write`, `website.manage`…) for `/admin`. | `lib/admin/roles.ts`, `access.ts` |
| Tenant from session | OBSERVED. Routes take the school from the verified session or the `dq_admin_tenant` cookie checked against memberships, never from the body. | `lib/api/v1`, `lib/admin/server.ts` |
| Audit | OBSERVED. `dpdp_audit_logs`, update and delete blocked by trigger (immutable); HQ billing audit. | migration 005 |
| Portals | OBSERVED. `/admin` (staff console), `/portal/principal`, `teacher`, `parent`, `student`, `driver`, `gate`, `desk`, `alumni`; `/hq` (Founder HQ). | `app/portal`, `app/hq` |
| Platform staff | OBSERVED. `platform_admins (user_id, email)`: one flat tier, no sub-roles. | migration 0xx |
| Sign-in | OBSERVED. Password (strong rules), email code, Google; school-branded sign-in on branch `feat/school-signin`. No MFA. Leaked-password check is OFF in auth settings (security advisor). | `lib/auth` |

## 2. Gaps against the brief

1. Two permission engines (`rbac.ts` and `roles.ts`). The brief forbids parallel engines: merge into one.
2. Only 8 roles; no vice principal, HOD, class teacher, exam controller, librarian, nurse, guardian types and so on.
3. No scope: a permission applies to the whole school. Missing own / assigned student / class / department / campus.
4. No education groups (trust → many schools) and no campuses.
5. Platform staff have one tier; no support, billing, security or auditor roles; no time-boxed support access.
6. No temporary grants with expiry, no custom roles, no separation-of-duties rules beyond "principal approves".
7. No MFA for privileged users; leaked-password check off.
8. No emergency lockdown or "sign out everywhere for this school"; no field masking rules beyond DPDP vault views.

## 3. Plan (PROPOSED), in small backward-compatible steps

Each step: migration in `supabase/pending` first, tests, screenshots, owner's yes, then production.

**Step 0, today, owner only.** Turn on leaked-password protection (Supabase → Auth → Passwords).

**Step 1. One permission engine with scopes.** Fold `roles.ts` capabilities into the `rbac.ts` catalogue (old names
kept as aliases). Add a role catalogue as code + data: each role has a tier (platform, group, school, department,
teaching, non-teaching, community), a parent role it inherits from, and permissions with a scope
(`own, assigned, class, department, campus, school, group, platform`). New enum values are added (Postgres enums only
grow, so this is safe); existing roles keep exactly their current rights. Add `membership_scopes (membership_id, kind,
ref_id)` so a class teacher is tied to her sections, an HOD to his department. Tests: every role × every permission,
and a cross-tenant test per table family.

**Step 2. Temporary grants, approvals, separation of duties.** `membership_grants (permission, scope, expires_at,
granted_by, reason)`; rules such as "who raised a refund cannot approve it"; every grant and approval written to the
immutable audit log.

**Step 3. Platform tiers and governance.** `platform_admins.role` (owner, super admin, technical, security, support,
billing, auditor). Support access to a school is time-boxed, needs a reason, and is audited. Suspend, reactivate,
sign-out-everywhere and emergency lockdown per school; soft delete with a waiting period before permanent deletion.
MFA (authenticator app) required for platform staff, principals and finance roles.

**Step 4. Groups and campuses.** `school_groups`, `group_memberships` (group owner, chairman, CEO, academic director,
finance controller…), `campuses`. A group role sees its schools read-only by default.

**Step 5. Portals and screens.** Department portals (exams, admissions, library, transport, reception, HR, nurse) on
the existing portal shell; navigation built from the one permission list. "Roles and access" screen for the
principal: assign roles and scopes, temporary access, custom roles from a permission picker (owner's yes needed,
since the admin console is frozen).

**Step 6. Education workflows** (guardian verification, transfers, promotions, substitutes, leave, payroll approvals)
on top of the engine, module by module.

Rollout: each step is a migration that only adds; old roles and routes keep working; no step removes a permission
someone has today without the owner's yes.
