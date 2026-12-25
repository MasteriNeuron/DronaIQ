# Identity, authorization and governance (steps 2-6): audit, target architecture, migration plan

17 Dec 2026. Builds on step 1 (`docs/architecture/rbac-audit-and-plan.md`, live). Labels: OBSERVED, INFERRED, PROPOSED.

## 1. Audit of what is live (OBSERVED)

| Area | State |
|---|---|
| Identity | One Supabase Auth user per person. Sign-in (password, email code, Google, school-branded pages) is untouched by this work. |
| Membership | `tenant_memberships (tenant_id, user_id, role, status, designation)`, **UNIQUE (tenant_id, user_id)**: one role per person per school. A teacher who is also a parent at the same school cannot be represented. |
| RLS helpers | `private.is_tenant_member(tenant, roles[])`, `private.member_role_in(tenant, text[])`, `private.my_role(tenant)`, `private.is_guardian_of(tenant, student)`. All read the one membership row. About 385 `security definer` functions re-check `m.role` inline. |
| App engine | `lib/auth/rbac.ts` (8 base roles x ~170 permissions, `canAs`), `lib/auth/roleCatalog.ts` (66 roles as designations that only narrow a base role). API routes: `requireTenantPermission` in `lib/api/v1.ts`; console: `requireAdmin` / `runAdminAction` in `lib/admin`. |
| Scopes | `membership_scopes (membership_id, kind section/class/subject/department/campus, ref_id, ref_label)`: stored, not yet enforced except teachers' sections in RLS. |
| Platform | `platform_admins (user_id, email, is_super)`: one tier. `/hq` gated by `is_platform_admin`. |
| Workflows | Tables exist: `staff_leave_requests` (pending/approved/rejected, `reviewed_by`), `payroll_runs` (draft → pending_approval → approved → locked, `prepared_by`, `approved_by`), `teacher_substitutions` (`assigned_by`), `promotion_batches` (`executed_by`), `guardians` + `student_guardians` (no verification state). No transfer table. |
| Gaps found | **Self-approval is possible**: `approve_staff_leave` does not compare the reviewer with the staff member; payroll approval does not compare `approved_by` with `prepared_by`. No temporary access, no approval requests, no groups, campuses or departments as data, no HQ sub-roles. |

## 2. Target architecture (PROPOSED, implemented in this branch)

### 2.1 Who someone is: one identity, many memberships, many roles

```
auth.users (one person)
 ├─ platform_admins            role: owner | super_admin | technical | security | support | billing | auditor   (HQ, independent of schools)
 ├─ group_memberships          per education group/trust: group_owner | chairman | group_ceo | academic_director | finance_controller | hr_director | group_admin
 └─ tenant_memberships         per school: base role (RLS) + designation          ← unchanged, still one row per school
     ├─ membership_roles       extra roles in the same school (teacher AND parent), each base role + designation, optional end date
     ├─ membership_scopes      where a role reaches: campus, department, class, section, subject, student
     └─ access_grants          temporary permissions: one permission, a scope, a mandatory expiry, revocable
```

The membership row stays the person's identity in the school, so nothing that reads it breaks. Extra roles live beside it.

### 2.2 One decision engine: RBAC + scopes + ABAC + separation of duties

`lib/authz/engine.ts` is pure (no I/O) and is the only place a decision is made:

1. **Tenant isolation first.** The resource's school must be the principal's school, or a school of a group the
   principal holds a group role in. Anything else is denied before roles are looked at.
2. **Status.** Suspended school or membership: deny.
3. **Role sources (RBAC).** Primary membership (base role narrowed by designation), every active extra role, group
   roles (read-only catalogue), and an active HQ support session (time-boxed, read-only).
4. **Temporary grants.** Active, unrevoked grants for that permission add a source with the grant's scope.
5. **Scope / ABAC.** Each source carries a reach: school, campus, department, class/section, assigned students, own.
   The resource's attributes (campus, department, section, student, owner) must fall inside it. With no resource the
   answer is coarse ("may this person do X somewhere?") and the caller filters data with `dataScope()`.
6. **Separation of duties** (`decideApproval`): the requester, and the person the request is about, can never decide
   it; the decider needs the request kind's decide-permission within scope.

Every decision returns `{ allow, reason, via }` so denials are explainable and auditable.

### 2.3 Enforcement in layers (never the browser)

| Layer | What enforces |
|---|---|
| API routes | `requireTenantPermission` resolves a principal (membership + extra roles + grants + scopes) and asks the engine. |
| Console and portals | `requireAdmin`, portal pages and server actions use the same principal and engine. Navigation is computed from it. |
| Database | New tables: RLS forced, no client policies, server role only. RLS helpers `is_tenant_member` and `member_role_in` also honour active extra roles. Separation-of-duties **triggers** on leave, payroll, approvals, grants and transfers fire whatever path writes. |

### 2.4 Portal families, not one dashboard per role

`lib/portals/families.ts` registers families (school console, department, campus, group, community). The department
family has eight members (examinations, admissions, finance, HR, library, transport, reception, medical), each a list of
modules with the permissions they need. One route, `/portal/dept/[dept]`, renders any member: its navigation, its
approval inbox and its workflows are resolved from the person's permissions and scopes at request time. `/portal/workspace`
lists every portal a person can open across their roles and schools, so one account moves between them.

### 2.5 Workflows on one approval engine

`approval_requests` (kind, subject, payload, requested_by, subject_user_id, status, decided_by) with a database rule
that `decided_by` is never `requested_by` or `subject_user_id`. Kinds and their permissions live in
`lib/modules/workflows/kinds.ts`: guardian verification, student transfer, promotion, substitute teacher, leave,
payroll, temporary access. Approving applies the effect through the module that owns the data.

## 3. Migration plan

| # | Migration | Effect on today's users |
|---|---|---|
| 061 | Org structure (`campuses`, `departments`, `school_groups`, `group_schools`, `group_memberships`), `membership_roles`, `access_grants`, `approval_requests`, `student_transfers`, `guardian_verifications`, `platform_admins.role`, `platform_support_sessions`; separation-of-duties triggers on leave and payroll; RLS helpers honour extra roles. | None: every new table is empty; the triggers only refuse self-approval, which no legitimate flow does. |

All of it only adds. It is written to `supabase/pending` and applied only after the owner's yes, with a backup first.
The app tolerates the tables being absent (empty extra roles, grants and requests), so the code can deploy first.

## 4. Known risks and limits

- ~385 older `security definer` functions check `m.role` on the membership row; an extra role is honoured by RLS
  helpers and the app engine, not by those functions. This can only refuse, never over-grant. Moving them to the
  helpers is follow-up work, module by module.
- Group and HQ roles are read-only into schools by default; any write into a school still needs a school membership.
- Grant expiry is enforced by the decision (`expires_at > now()`), and a sweep marks expired grants for the audit trail.

## 5. Remediation after the independent audit (migration 062)

Audit verdict on the first version of this branch: do not merge (2 high, 7 medium). Each finding and its fix:

| Id | Finding | Fix | Evidence |
|---|---|---|---|
| H1 | HQ roles were labels; four files used the permission check | every HQ page, action and route names an `hq:` permission | `tests/hq-gates.test.ts` |
| H2 | scoped grants and pinned roles passed route checks school-wide | refused in service, ignored by loader, forbidden by constraints, UI notice | `tests/authz-load.test.ts`, `tests/authz-workflows.test.ts`, AUD-TEN-5 |
| M1 | separation-of-duties triggers covered UPDATE only | INSERT and UPDATE, approver validated, frozen after decision, payroll order enforced | AUD-SOD-1..5 |
| M2 | scope loader failed open | `membership_scopes` read throws | `tests/authz-load.test.ts` |
| M3 | `approval_decide` trusted the caller | database authority check; non-delegable permissions refused | AUD-TEN-3, AUD-TEN-4 |
| M4 | grant `scope_ref` not validated | only school-wide grants exist, so no reference to validate | AUD-TEN-5 |
| M5 | duplicate pending requests | unique index | AUD-TEN-6 |
| M6 | creator lost in audit; groups, campuses, departments unaudited | creator columns; audit triggers; `group_audit_logs` | AUD-AUDIT-1, AUD-AUDIT-2 |
| M7 | RLS honours extra roles by base role only | documented in section 4 and HANDOFF; pinned roles can no longer exist | this document |
| L1 | stray `tests/.tmp-*.ts` | removed | git |
| L2 | inbox capped before filtering | filter first, then cap | `tests/authz-workflows.test.ts` |
| L3 | `has_access_grant` unused | documented as for future policies | HANDOFF |
| L5 | three foreign keys without an index | indexes in 062 | catalog check in AUD-ROLL-1 |
| L4, L6 | transfer and guardian verification advisory; no fee-waiver path | disclosed, not changed | HANDOFF |

Rollback for 061 and 062 together: `supabase/rollback/20261217000061_062_authz_rollback.sql`, proven by catalog diff (AUD-ROLL-1).
