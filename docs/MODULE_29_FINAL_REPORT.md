# Module 29: Workflow Automation and Governance (backend)

Branch `feat/m29-workflow-governance-claude`, built on `feat/m27-identity-access-claude` (`eb5e72c8`, which already contains M26, M27, M28 and M23). Pushed, **not merged, not deployed, migration not applied anywhere real.** Gemini Neon builds the screens from the contract below.

## What was reused, what was added

Reused unchanged:
- `public.domain_events` (the existing outbox) is **read, never consumed**: M29 keeps its own cursor and does not register a handler, because `core/events` allows one handler per event type and other modules own those.
- M18 communication outbox through `comms_outbox_enqueue_v1`, and in-app notifications through `private.notify`. No second notification queue.
- M27 `private.iam_actor` (role, active membership, no narrowed designation) for who may build and govern, and its immutable-log pattern.
- M28 campus scope (`campus_scope_state`, `campus_allows_user`, `campuses`) for who may see and approve what at which campus.
- The owning modules' own decision functions (M4, M17, M21, M23). A workflow never writes their tables.
- `tenants`, `tenant_memberships`, the cron secret and `cronAuthorized`, `tenantRoute`, `requireTenantPermission`.

Added (migration `20261225000160_workflow_governance_m29.sql`, 88 migration versions, no collisions):
- 14 tables, all `wf_`-prefixed, RLS enabled and forced, service role only: `wf_definitions`, `wf_versions`, `wf_components`, `wf_runs`, `wf_run_steps`, `wf_approvals`, `wf_approval_assignees`, `wf_delegations`, `wf_sla_policies`, `wf_tasks`, `wf_schedules`, `wf_policy`, `wf_events`, `wf_event_cursor`.
- 80 functions: 39 public `wf_*_v1` for people, 3 engine entry points (`wf_ingest_v1`, `wf_work_v1`, `wf_tick_v1`) for the scheduler, and private helpers. All `security definer`, `search_path = ''`, executable by the service role only.
- TypeScript: `lib/modules/workflow/{schemas,service,http,templates}.ts`, routes under `app/api/v1/workflow/**`, cron `/api/cron/workflow`.

Not built, on purpose: a second workflow engine, approval system, notification queue or permission engine; dynamic SQL or code in definitions; duplicate records of other modules' data. No permission was added to `PERMISSIONS`.

## How it works

A definition is **data** interpreted by one fixed engine written in SQL. There is no code, no SQL and no expression engine beyond a small comparison language.

```
spec = { trigger, start, steps }
trigger: { type: "event" | "record_status" | "schedule" | "manual", ... }
  event:         { event_type: "fee.payment.received" | "transport.*", filter?: <condition> }
  record_status: { event_type, status_field, to }
  schedule:      { kind: "interval", every_minutes: 15..43200 } | { kind: "daily", at: "HH:MM" } | { kind: "weekly", at: "HH:MM", weekday: 1..7 }   (India time)
  manual:        started by an administrator
steps: { <key>: step }, 1 to 60 steps
step types: action | condition | approval | parallel | task | wait | end | noop | use (a reusable component, copied in when the version is saved)
condition: { op: eq|neq|gt|gte|lt|lte|in|contains|exists, path, value } | { all: [...] } | { any: [...] } | { not: ... }
paths: trigger.payload.<field>, steps.<key>.output.<field>, context.approval.<field>
values: "{{trigger.payload.amount}}" is replaced once, never re-interpolated
```

Each step runs in its own sub-transaction, so its effect and its bookkeeping commit together and a retry cannot repeat a side effect. A step has `max_attempts` (policy default 3) with exponential back-off; after the last attempt the run is a **dead letter** that an administrator requeues (with a reason) or discards (with a reason). `on_error: "continue"` lets a run go on past a failing step. Runs have `unique(tenant, idempotency_key)`, steps have `unique(run, step, token)`, and a definition that loops is stopped by that conflict.

### Rules enforced in the database

| Rule | Where |
|---|---|
| Authors and approvers of change are `super_admin` or `principal` with no narrowed designation; watchers also include `admin_staff`. A campus-scoped principal may author only definitions wholly inside their own campuses. | `private.wf_admin`, `wf_viewer`, `wf_covers_def` |
| A definition runs as a named person (`run_as`) who must be an active member, ranked no higher than the author, and is checked again every time a step runs. | `wf_def_create_v1`, `private.wf_dispatch` |
| Only the allowlisted actions exist; parameters are checked against the catalogue (unknown or missing ones are refused); references to missing steps, unknown operators and unknown step types are refused at save time. | `private.wf_spec_check`, `private.wf_actions` |
| `event.emit` may only emit `wf.*` events, and an event chain stops at depth 3. | `private.wf_dispatch`, `wf_ingest_v1` |
| Change approval (policy `require_change_approval`, default on): draft → submit → a **different** administrator decides → publish. The author's own decision is refused and logged (`change.denied_self`). A rejection needs a reason. Only a super admin can switch the policy off. | `wf_version_*`, `wf_policy_set_v1` |
| Versions are numbered, a published spec can never be edited or deleted (trigger), the prior version is retired on publish, and a rollback is a new draft copied from an old version (`from_version`) that goes through the same approval. | `wf_versions` triggers, `wf_version_create_v1` |
| Approvers are resolved from roles and named people, filtered by M28 campus scope, never the maker, never someone who approved an earlier level of the same step. If nobody qualifies, the SLA policy's fallback roles take it; if still nobody, the step fails (it is never auto-approved or skipped). | `private.wf_approvers`, `wf_approval_make` |
| Maker-checker: the maker is the first valid user id among the event payload's `actor_user_id`, `requested_by`, `created_by`, `maker_user_id`, or the person who started a manual run. The maker cannot decide, by role, by delegation or by being the starter. | `wf_approval_decide_v1` |
| Eligibility is checked again when the decision is made (role lost, membership suspended), so a stale assignment cannot be used. | same |
| Rejection needs a reason of at least 3 characters; assignee decisions, closed approvals and finished steps cannot be rewritten (triggers). | same, immutability triggers |
| Delegation: up to 90 days, optionally for one campus, revocable; a delegate decides on the delegator's behalf, recorded as `on_behalf_of`; the maker can never be a delegate for their own request. | `wf_delegation_*` |
| Approval SLA: reminder, then two escalations to the fallback roles, then expiry, which is a **rejection**, never an approval. Task SLA: at risk, breached, escalated once per level. | `wf_tick_v1` |
| Domain adapters run as the **last approver** (the owner module's own authorization applies to that person); other actions run as `run_as`. If the owner refuses, the run fails and retries or dead-letters, and the owner's record is unchanged. | `private.wf_dispatch` |
| Event log `wf_events` is append-only (update, delete and truncate are blocked) and is never purged. Only run history is purged, after the school's `retention_days` (90 to 3650, default 365). | triggers, `wf_tick_v1` |
| A workflow reacts only to events raised after its version was published (no surprise runs from old events). | `wf_ingest_v1` |
| Concurrent workers claim runs with `for update skip locked`; the approval decision locks the run, then the approval; ingest takes a per-school cursor lock. | `wf_work_v1`, `wf_approval_decide_v1`, `wf_ingest_v1` |
| A refused decision returns `{denied: "self_approval" | "not_an_approver" | "not_eligible"}` as data (so its security log row survives the transaction); the TypeScript service turns it into **HTTP 403**. | `wf_approval_decide_v1`, `wf_version_decide_v1`, service |

## Action catalogue (what a workflow may do)

Served by `GET /api/v1/workflow/catalog` with the trigger types, step types, operators, role names and limits.

| Action | Owner (module) | Runs as | Parameters (`!` required) |
|---|---|---|---|
| `notify.in_app` | `private.notify` (M18 in-app) | run-as | `title!`, `user_id` or `role`, `body`, `url` |
| `comms.enqueue` | `comms_outbox_enqueue_v1` (M18) | run-as | `channel!`, `category!`, `recipient_kind!`, `recipient_id!`, `template_key!`, `locale`, `payload` |
| `task.create` | `wf_tasks` (M29) | run-as | `title!`, `description`, `assignee_user_id` or `assignee_role`, `priority`, `due_minutes`, `sla` |
| `event.emit` | `emit_domain_event` | run-as | `event_type!` (must start `wf.`), `payload` |
| `facility.request_decide` | `facility_request_decide_v1` (M23) | last approver | `id!`, `decision!` (approve, reject, duplicate), `note` |
| `reception.visit_decide` | `reception_visit_decide_v1` (M21) | last approver | `id!`, `decision!` (approve, deny), `note` |
| `family.leave_decide` | `family_leave_decide_v1` (M4) | last approver | `id!`, `decision!` (approved, rejected), `note` |
| `procurement.indent_decide` | `fin_indent_decide` (M17) | last approver | `id!`, `decision!` (approve, reject), `note` (3+ characters to reject) |
| `inventory.adjustment_decide` | `inventory_adjustment_decide_v1` (M17) | last approver | `id!`, `decision!` (approve, reject), `note` |

`comms.enqueue` with a template that does not exist is stored as `suppressed` by M18 (its own rule), not an error.

## Module event and action contract

**Events a workflow can start from** (emitted today through `emit_domain_event`; a trigger names the type, `fee.*` style prefixes are allowed): `student.enrolled`, `fee.payment.received`, `payment.captured`, `staff.created`, `document.expired`, `document.expiring`, `attendance.absent_marked`, `attendance.punch.received`, `admission.lead.enrolled`, `campus.created`, `campus.status_changed`, `campus.staff_reassigned`, `campus.student_transferred`, `academic_session.activated`, `promotion.executed`, `invite.accepted`, `transport.document.expiring`, `transport.speed.violation`, `dpdp.breach.opened`, `dpdp.erasure.notice`, `consent.revoked`, `tally.sync.dead`, and `wf.*` events that workflows emit themselves. A school can trigger on any event type the platform emits; the catalogue endpoint lists the known ones.

**Campus scoping:** an event whose payload carries `campus_id` reaches only definitions whose campuses include it; an event with no campus reaches school-wide definitions only.

| Module | How M29 connects today | Status |
|---|---|---|
| M18 communications | `notify.in_app`, `comms.enqueue` actions | Integrated, tested |
| M23 facilities | `facility.request_decide` after an approval chain | Integrated, tested end to end with a real request row; an unauthorized approver is refused by M23 and the request is left unchanged |
| M4 family, M17 procurement and inventory, M21 reception | decision actions that call the owner's own function | Adapters built and allowlisted; **not exercised against seeded records in the M29 tests**, because each needs a large fixture owned by that module. Their authorization is the owner's. |
| M2, M11, M12, M13/14, M15, M16/17, M24, M25, M26, M27, M28 | Event-triggered workflows (events above), notifications, tasks and approvals; M28 campus scope and M27 roles are used for who may approve | Event side integrated; **no domain-record adapter** for these modules yet. Adding one means one `elsif` in `private.wf_dispatch`, one catalogue entry in `private.wf_actions`, and tests, in a later migration. |
| M30 (next) | Integration events can be consumed the same way (event type → workflow) | Not started |

## API for Gemini Neon

All under `/api/v1/workflow`. The school and the person come from the session, never from the body. Unknown fields in a body or query string are refused (`422`). Permission names are the app's existing ones; the database enforces the real roles. Errors: `403 forbidden` (role, campus, self-approval, not an approver), `404 not_found` (also for another school's id), `409 conflict` (closed, stale, duplicate), `422 invalid_value`.

"Admin" routes use `invites:manage` and plugin `core.rbac`; the database requires `super_admin` or `principal` to change things and also lets `admin_staff` watch (marked *view*). "Self" routes use `notifications:read` or `portal:read`, so any signed-in staff member can see and act on their own work; MFA policy applies as for every other route.

| Route | Who | Request | Response |
|---|---|---|---|
| GET `/catalog` | admin (view) | | `{ trigger_types, step_types, operators, actions{name→{module, owner_function, as, params}}, approver_roles[], known_event_types[], limits }` |
| GET `/templates` | admin | | `{ templates[{ key, name, description, kind, module, spec }] }` (static starting points; they still go through change approval) |
| GET / POST `/definitions` | view / author | list `kind?, status?, q?`; create `{ key, name, description?, kind: workflow|rule, campus_ids[], spec, run_as? }` | list `[definition{ …, failed_30d }]` (a plain array); create `{ id, version_id, ... }` (a draft) |
| GET `/definitions/{id}` | view | | definition with `versions[{ id, version, state, author, run_as_user, ... }]` and `current_version_id` |
| POST `/definitions/{id}/status` | author | `{ action: suspend|resume|archive, reason }` | definition (a suspended definition stops starting runs and firing schedules) |
| POST `/definitions/{id}/versions` | author | `{ spec }` or `{ from_version }` (rollback copy), `run_as?` | `{ version_id, version, state: "draft" }` (one open draft at a time: `409`) |
| GET / PATCH `/versions/{id}` | view / author | patch `{ spec, run_as? }` (drafts only) | version with `spec` |
| POST `/versions/{id}/submit` | author | | `{ state }` (`submitted`, or `published` when change approval is off) |
| POST `/versions/{id}/decision` | a different admin | `{ approve, note? }` (note 3+ chars to reject) | version; **403** if the author tries |
| GET / POST `/components`, DELETE `/components/{key}` | view / author | `{ key, name, entry, steps }` | components (a component is copied into a version when saved) |
| GET / POST `/runs` | view / admin | list `definition_id?, status?, from?, to?, limit(≤200), offset?`; start `{ definition_id, payload, campus_id?, idempotency_key? }` (manual definitions only) | list `{ items[run], total }`; run |
| GET `/runs/{id}` | view | | `{ run fields, steps[], approvals[{ …, assignees[] }], tasks[], events[] }` |
| POST `/runs/{id}/cancel`, `/retry`, `/discard` | admin | `{ reason }` (3+ chars) | run (`retry` requeues a failed or dead run; `discard` closes a dead letter) |
| GET `/approvals` | self (`scope=mine`), admin (`scope=all`) | `scope?, status?, run_id?` | `[approval{ id, run_id, step, level, of, mode, title, subject, status, due_at, overdue, escalation_level, maker_user_id, can_decide, assignees[] }]` |
| POST `/approvals/{id}/decision` | an assignee or delegate | `{ approve, reason? }` (reason 3+ chars when rejecting) | approval; **403** `self_approval`, `not_an_approver`, `not_eligible`; `409` if already closed |
| GET / POST `/delegations`, DELETE `/delegations/{id}` | self | `{ delegate_id, ends_at (≤90 days), campus_id?, reason }` | delegation |
| GET / POST `/tasks` | self (`scope=mine`) / admin | list `scope?, status?, run_id?, overdue?`; create `{ title, description?, assignee_user_id or assignee_role, campus_id?, priority, due_minutes?, sla? }` | task (`sla_state`: ok, at_risk, breached; `overdue`) |
| POST `/tasks/{id}` | assignee or admin | `{ action: start|complete|cancel (admin), note? }` | task; completing a task step resumes its run |
| POST `/tasks/{id}/reassign` | admin | `{ user_id or role, reason }` | task |
| GET / PUT `/sla` | view / admin | `{ key, name, applies_to: approval|task, due_minutes, remind_before, escalate_after[1..3], escalate_to[1..3 roles], active }` | policies |
| GET / PUT `/policy` | view / admin | `{ require_change_approval?, retention_days (90..3650)?, max_attempts (1..10)?, expected_version? }` | `{ ..., version }` (`409` when stale; switching approval off needs a super admin) |
| GET `/dashboard` | view | | `{ runs_by_status, active_workflows, pending_approvals, overdue_approvals, open_tasks, breached_tasks, dead_letters, recent_failures[run] }` (campus-scoped administrators see their campuses) |
| GET `/metrics` | view | `days?` (≤365) | `{ days, by_workflow[{ definition_id, key, runs, completed, failed, dead, avg_seconds, success_rate }], approvals{ total, approved, rejected, expired, pending, median_decision_minutes }, tasks{…}, steps{ total, failed, retried } }` |
| GET `/events` | view | `category?, action?, definition_id?, run_id?, actor_user_id?, from?, to?, limit(≤500)` | `[{ id, occurred_at, category, action, actor_user_id, actor_role, definition_id, version_id, run_id, ref_id, before, after, meta }]` |
| GET `/governance-report` | view | `from?, to?` | `{ from, to, definitions, changes{ published, rejected, submitted, self_approval_blocked }, approvals{ approved, rejected, expired, self_approval_blocked, not_eligible_blocked, delegated_decisions }, sla{ task_breaches, task_escalations, approval_escalations }, dead_letters{ entered, requeued, discarded }, admin_activity[{ actor_user_id, role, actions }], policy{ retention, run_history_days, event_log } }` |

Cron `/api/cron/workflow` (every minute, same bearer secret as the other cron routes) runs ingest, work, tick and work again. It is safe to run from two places at once. A row was added to the table in `docs/DEPLOY_MILESWEB.md`.

Run states: `pending` (due now), `waiting` (a wait, approval or task is open, or a retry is scheduled), `completed`, `failed`, `cancelled`, `dead`. Approval states: `pending`, `approved`, `rejected`, `expired`, `cancelled`. Version states: `draft`, `submitted`, `published`, `retired`, `rejected`.

**Screens suggested:** definition list and builder (step graph from `spec`, with `GET /catalog` to populate action pickers), version history with diff, change-approval queue, my approvals with delegate, task board, dead-letter console, monitoring dashboard, governance report, policy and SLA settings.

## Test results

| Check | Result |
|---|---|
| PGlite `tests/db/workflow-m29.test.ts` (34 tests covering the twelve areas: event, schedule, branching, sequential and parallel approvals, maker-checker, campus approvers, SLA and escalation, duplicates and retries, partial-failure recovery, isolation and unauthorized attempts, immutability, M18 and M23 integration, templates, direct database access) | PASS |
| Real PostgreSQL 17, separate connections (`workflow-m29-concurrency.pg.test.ts`, 8 tests, run 3 times: replay and lock-down, 8 workers over 40 runs, same-key starts, 6 racing ingesters over 20 events, a worker that dies holding a run, two approvers deciding at once, racing ticks, cross-school) | PASS |
| Unit (`tests/unit/workflow-m29.test.ts`, 7 tests: shapes, 403 mapping, templates) | PASS |
| Security guards (344 tenant-scoped tables, function grants; the 14 `wf_` tables added) | PASS |
| `tsc --noEmit`, ESLint on changed files, migration version check (88) | PASS |
| Full suite | 5 failures, all among the known 6 that fail identically on the untouched base (desk-modules SLA, hero-studio, site-nonce-navigation, 2 in site-phone-header) |
| `next build` (with the worktree-only scratch edit to the Turbopack root, reverted) | PASS |
| M4, M17 and M21 adapters against seeded records | NOT RUN |
| Hosted database, real provider calls, browser click-through | EXTERNALLY UNVERIFIED / NOT RUN |

Bugs the tests found and fixed before this report: ambiguous column names in the approval and delegation functions, a workflow reacting to events older than its own publication, manual runs not excluding their starter as an approver, and unknown condition operators passing validation.

## Honest limits and open owner decisions

- **Ingest polls** `domain_events` with a per-school cursor and a 2-minute re-scan of late-committing rows (the run key makes the re-scan harmless). It does not mark events consumed, so other handlers are unaffected. With the cron at one minute, an event starts its workflow within about a minute.
- **Event payloads decide the maker and campus.** If an emitting module does not put `actor_user_id` (or `requested_by`, `created_by`, `maker_user_id`) and `campus_id` in its payload, maker-checker falls back to "no known maker" and the run is school-wide. Check each module's payload before relying on it.
- **Adapters run as the last approver.** That person must themselves be allowed by the owner module to decide the record; if they are not, the run dead-letters rather than overriding the owner. Only M23 was proven end to end here.
- **Only an administrator who is a `principal` or `super_admin` can author or approve change.** A principal with a designation (a narrowed role) cannot. M27 extra roles do not grant authorship.
- **Run history is purged after retention; the event log is not.** Event rows carry ids and `before`/`after`/`meta` of the workflow's own records (definitions, approvals, tasks, policy). Reasons typed by people are kept there, so they are retained with the log.
- Notification delivery beyond in-app belongs to M18 and needs its templates; nothing was sent for real here.
- The hosted database was not touched. To go live: apply the migration, add the cron row, then publish a first definition (it needs a second administrator to approve unless a super admin turns the policy off).
- Rule engine is deliberately small: comparisons, `all`/`any`/`not`, no arithmetic, no loops other than a bounded retry. Anything richer is a new reviewed step type, not code in a definition.

Next module: **M30, Integrations and External Services.**
