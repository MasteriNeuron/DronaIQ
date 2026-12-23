# Module 37: Accreditation & Compliance: Final Report

Branch `feat/m37-accreditation-compliance-claude`, built on the M36 branch (`5eed2b2b9b327878f04f61cacab4d7a7f9ec19dc`). Backend only. Gemini Neon builds the screens (section 12). Nothing here is merged, deployed or applied to a hosted database. No pull request was opened. Neon's in-progress M35 branch was neither used nor touched, and M37 does not depend on it.

## 1. What this module is, and is not

M37 is the school's own record of the standards and rules it has to meet and how well it meets them: frameworks (a board's accreditation standards, a safety code, a trust policy), the obligations the school derives from them, the evidence that backs each one, internal self-assessments, findings, corrective actions, a risk register, a compliance calendar, reports and accountability.

It **is** an internal self-assessment and evidence system. Every output is labelled `basis: internal_self_assessed`, `regulator_certified: false`, `externally_verified: false` (or `accreditation_granted: false`).

It **is not**:
- A regulator integration. There is none. Nothing is submitted to, or fetched from, any authority. A submission to an authority is **recorded by a person** with a reference (`submitted_by_system: false`); an external outcome is recorded by a person (`verified_by_system: false`).
- A certificate. No status, score or report implies certification, grant or approval by a regulator.
- A document store (M25 owns documents), a staff register (M13), a notice system (M18) or an event bus (M29).
- A safeguarding or special-education view. M34 data is never read, counted or exposed by M37 (the source summary refuses it).

## 2. Reuse versus added

| Reused | How |
|---|---|
| M25 documents | An evidence version may point at an M25 document; the document must be active, created by the submitter or `visibility = 'office'`, and in the same campus. Student and staff-subject documents and the identity, medical, hr and transfer categories are refused. M25 still enforces its own access; each read through M37 is logged. |
| M13 `staff_profiles` | Owners, assignees and duty holders are people with a staff profile. |
| M28 campus scope | `private.campus_scope_state` through `cmp_covers`. |
| M18 notices | The sweep queues in-app reminders (generic text only; queued is not delivered; at most one per day per record). |
| M29 | Event based only: opaque `compliance.*` domain events with payload `{id}` only. M29 has no contract for compliance approvals, so approvals are M37's own. |
| M17 (fixed asset, vendor), M23 (location, request), M36 (asset) | `module_reference` evidence and read-only aggregates through `cmp_source_summary_v1`. Nothing is copied. |
| Added | 31 `cmp_*` tables, 152 functions (public `cmp_*_v1` plus `private` helpers), 80 route files with 95 handlers, one cron route. |

## 3. Tables (all school scoped, row level security enabled and forced, no client privileges, service role only)

`cmp_frameworks`, `cmp_duties`, `cmp_audit`, `cmp_versions`, `cmp_standards`, `cmp_std_reqs`, `cmp_score_levels`, `cmp_version_scopes`, `cmp_adoptions`, `cmp_obligations`, `cmp_obligation_reqs`, `cmp_obligation_history`, `cmp_submissions`, `cmp_evidence`, `cmp_evidence_versions`, `cmp_evidence_links`, `cmp_evidence_reviews`, `cmp_templates`, `cmp_assessments`, `cmp_schedules`, `cmp_items`, `cmp_item_history`, `cmp_comments`, `cmp_signoffs`, `cmp_findings`, `cmp_root_causes`, `cmp_actions`, `cmp_action_updates`, `cmp_risks`, `cmp_risk_versions`, `cmp_risk_links`.

Append only (update, delete and truncate refused by trigger, even to the owner): audit, evidence reviews, obligation history, item history, risk versions, action updates, signoffs, root causes and others (10 tables). Published framework versions are frozen by trigger. Closed findings, approved or cancelled assessments and their items are kept by trigger.

Migration: `supabase/migrations/20261230000230_accreditation_compliance_m37.sql`. The `0230` stamp sorts after M36 (`20261229000220`) and after Neon's M35 file name (`20261230000220`), so the chain order is stable whichever merges first.

## 4. Duties and capabilities (the role matrix)

There is no new RBAC and no automatic access for principal, admin or teacher. Roles are M37 duties (own table `cmp_duties`), given only by a principal or super admin; nobody can grant themselves compliance admin, accreditation coordinator, signatory or trust admin (refused and audited). Campus scope comes from the duty's campus and the person's M28 scope.

| Duty | Scope | Can |
|---|---|---|
| `compliance_admin` | school | manage frameworks; publish a version someone else wrote and submitted; review obligations; approve assessments; decide risks; verify actions; read the audit |
| `accreditation_coordinator` | school | create and edit frameworks, obligations, evidence, assessments, findings, actions, risks; adopt versions; record submissions |
| `campus_coordinator` | campus (required) | the same for one campus; campus sign-off |
| `evidence_owner` | department (required) | create, version and submit evidence and actions for the department |
| `reviewer` | school | decide evidence and assessment items; raise findings; never on own submission |
| `internal_auditor` | school | review items, raise findings, read reports and audit; cannot verify own work |
| `signatory` | school | sign off; approve assessments and decide risks they neither created nor completed |
| `external_assessor` | one framework, expiry at most 120 days | read that framework only; ended by the sweep when expired |
| `trust_admin` | school wide (trust level obligations) | trust level obligations |

Maker-checker (all refused as 403 and audited): evidence reviewer is not the submitter or owner; the version publisher is neither author nor submitter; item reviewer is not the responder; the assessment approver neither created nor completed it; campus sign-off precedes school approval; an action is verified by someone who is not its owner, completer or creator; a finding is closed by someone who is not its owner; a risk is decided by someone who is not its owner or creator.

## 5. Frameworks, obligations and evidence

- Versions go draft, submitted, published, superseded or retired. One open draft and one published version per framework. Adoption is unique per framework and campus; renewal and lapse are tracked.
- Obligations carry an `effective_status` derived from dates (`expired`, `overdue`), never typed. A status of compliant needs reviewed, approved, unexpired evidence.
- Evidence sources: `m25_document`, `module_reference`, `manual_statement`. **An upload is never automatically verified**: every item needs a reviewer decision, one decision per version (a unique row, so a race lands once). A decision requires a new version before resubmitting. A new version resets to draft. A replacement keeps the old item until the new one is approved. Expiry is applied by the sweep.

## 6. Assessments, findings, actions, risks

- Assessment items are generated from the template levels; scoring modes none, points, weighted, maturity. Mandatory items cannot be marked not applicable. Items freeze at completion.
- A finding closes only after a verified action (an observation needs none). A risk rating is arithmetic; acceptance needs a residual rating and a non-owner decider.
- The sweep (`cmp_sweep_all_v1`, cron `/api/cron/compliance`, daily `30 1 * * *`, row added to `docs/DEPLOY_MILESWEB.md`) expires evidence, queues reminders, escalates overdue actions, findings and adoptions (finding level 2 after 30 days overdue), creates scheduled assessments as drafts and ends expired external assessor duties. It is safe to run twice at once (tested).

## 7. Reports

`GET /api/v1/compliance/reports?kind=` with: `readiness`, `framework_completion`, `criterion_coverage`, `campus_status`, `obligations_due`, `evidence_gaps`, `assessment_performance`, `findings`, `actions`, `risks`, `accountability`, `trend`, and `external_summary` (approved assessments only, labelled self assessed). Export needs the export capability and is logged. Reports are campus limited and never include M34 data.

## 8. Security posture

- Every function is `security definer`, `search_path = ''`, tenant first, revoked from public, anon and authenticated (verified on real PostgreSQL for all 97 public `cmp_*` functions).
- Visibility helpers use `coalesce(..., false)`: a NULL can never open a record (a defect found and fixed during testing).
- Idempotency keys use an advisory lock plus an exists check; optimistic `version` on updates.
- Free text is length bound; the strict zod schemas refuse unknown fields (422).
- A `{denied}` result is audited and returned as 403 with no reason; a cross school or invisible record is 404.

## 9. Integrations (status, honestly)

| Module | Status |
|---|---|
| M25 documents | **Integrated** (evidence versions point at documents; reads logged) |
| M13 staff | **Integrated** |
| M28 campus scope | **Integrated** |
| M18 notices | **Integrated** (in-app, queued is not delivered) |
| M29 | **Event based only**. Opaque `compliance.*` events are emitted; no approval workflow contract exists, so none is claimed. |
| M17, M23, M36 | **Reference and aggregate only** (read, never copied or altered) |
| M34 | **Excluded by design** |
| M26 analytics | **Not integrated** (own report functions) |
| Regulator or accreditation body | **None. EXTERNALLY UNVERIFIED by construction.** |
| Other modules with no contract (attendance, exams, fees, transport, hostel, library, HR etc.) | **No contract**: not integrated and nothing invented; evidence can be a manual statement or an M25 document |

## 10. Notifications, events and logs

In-app reminders only (generic wording, no identifying detail, no real delivery). The sweep writes `cmp_audit` rows; `cmp_audit_v1` is readable by compliance admin and internal auditor. Document reads, report exports, denied attempts and self-grant attempts are all audited. Event types: `compliance.framework.published`, `compliance.assessment.opened`, `.completed`, `.approved`, `compliance.evidence.submitted`, `.expired` and decisions, `compliance.finding.raised`, `.escalated`, `compliance.action.completed`, `.escalated`, `compliance.obligation.overdue`, `.review_requested`, `compliance.adoption.renewal_due`, `.lapsed`.

## 11. Shared test infrastructure edit

`tests/db/rpcAdapter.ts`: `JSON_ARGS` now includes `p_levels` and `p_scopes` so jsonb arrays are sent as JSON by the PGlite adapter. No other shared test file was changed except the guard (31 tables, count 463 to 494).

## 12. Handover for Gemini Neon (no screens were built)

All routes are `/api/v1/compliance/...`, JSON, session authenticated; the school and person come from the session and are never sent. Every body is strict (unknown field is 422). Permissions required on the session: `notifications:read`, `portal:read` (plugin `core.rbac`). Errors: 401 not signed in, 403 forbidden (including each refused maker-checker step, no reason given), 404 not found or not visible, 409 wrong state, stale `version` or duplicate, 422 invalid. Creates take an idempotency key where the schema names one; updates take `expected_version`.

Routes (the right column of "Who" is a summary; always handle 403 and 404). `[id]` is a UUID.

| Method | Route | Who the database lets through | Body or query schema (`lib/modules/compliance/schemas.ts`) |
|---|---|---|---|
| GET | `/api/v1/compliance/duties` | principal/super admin, compliance admin, internal auditor | - |
| POST | `/api/v1/compliance/duties` | principal/super admin only; no self-grant of admin duties | dutyAssign |
| GET | `/api/v1/compliance/duties/me` | any staff (own duties) | - |
| DELETE | `/api/v1/compliance/duties/[id]` | principal/super admin | - |
| GET | `/api/v1/compliance/dashboard` | any staff; counts limited to what the person may see | - |
| GET | `/api/v1/compliance/frameworks` | any compliance duty holder; external assessor sees only the granted framework | - |
| POST | `/api/v1/compliance/frameworks` | compliance admin, accreditation coordinator (school-wide) | frameworkCreate |
| GET | `/api/v1/compliance/frameworks/[id]` | as frameworks list | - |
| PATCH | `/api/v1/compliance/frameworks/[id]` | compliance admin, accreditation coordinator | frameworkUpdate |
| POST | `/api/v1/compliance/frameworks/[id]/versions` | compliance admin, accreditation coordinator | versionCreate |
| GET | `/api/v1/compliance/versions/[id]` | as frameworks list | - |
| PATCH | `/api/v1/compliance/versions/[id]` | framework managers; draft only | versionUpdate |
| POST | `/api/v1/compliance/versions/[id]/submit` | framework managers; draft only | - |
| POST | `/api/v1/compliance/versions/[id]/publish` | compliance admin who neither wrote nor submitted it | - |
| POST | `/api/v1/compliance/versions/[id]/return` | compliance admin | reasonBody |
| POST | `/api/v1/compliance/versions/[id]/retire` | compliance admin | reasonBody |
| POST | `/api/v1/compliance/versions/[id]/standards` | framework managers; draft only | standardAdd |
| PUT | `/api/v1/compliance/versions/[id]/score-levels` | framework managers; draft only | scoreLevels |
| PUT | `/api/v1/compliance/versions/[id]/scopes` | framework managers; draft only | scopeSet |
| GET | `/api/v1/compliance/versions/[id]/applicability` | as frameworks list | applicabilityQuery |
| PATCH | `/api/v1/compliance/standards/[id]` | framework managers; draft only | standardUpdate |
| DELETE | `/api/v1/compliance/standards/[id]` | framework managers; draft only | - |
| POST | `/api/v1/compliance/standards/[id]/requirements` | framework managers; draft only | reqAdd |
| DELETE | `/api/v1/compliance/requirements/[id]` | framework managers; draft only | - |
| GET | `/api/v1/compliance/adoptions` | compliance duty holders (campus-limited) | - |
| POST | `/api/v1/compliance/versions/[id]/adopt` | compliance admin, accreditation coordinator | adopt |
| POST | `/api/v1/compliance/adoptions/[id]/renew` | compliance admin, accreditation coordinator | adoptionRenew |
| POST | `/api/v1/compliance/adoptions/[id]/withdraw` | compliance admin, accreditation coordinator | reasonBody |
| POST | `/api/v1/compliance/adoptions/[id]/external-record` | compliance admin, authorised signatory; a recorded statement, not system-verified | externalRecord |
| GET | `/api/v1/compliance/obligations` | duty holders; campus obligations only for their campus | obligationsQuery |
| POST | `/api/v1/compliance/obligations` | compliance admin, coordinators (trust level: admin, coordinator, trust admin) | obligationCreate |
| GET | `/api/v1/compliance/obligations/[id]` | as obligations list | - |
| PATCH | `/api/v1/compliance/obligations/[id]` | compliance admin, coordinators | obligationUpdate |
| POST | `/api/v1/compliance/obligations/[id]/status` | writers set applicable/pending/under review; reviewers decide, never the preparer | obligationStatus |
| POST | `/api/v1/compliance/obligations/[id]/requirements` | compliance admin, coordinators | oblReqAdd |
| POST | `/api/v1/compliance/obligations/[id]/submissions` | compliance admin, coordinators | submissionAdd |
| PATCH | `/api/v1/compliance/submissions/[id]` | compliance admin, coordinators; records an outside submission, never makes one | submissionUpdate |
| POST | `/api/v1/compliance/signoffs` | campus coordinator or signatory (campus); signatory (school); never the preparer | signoff |
| GET | `/api/v1/compliance/evidence` | duty holders; confidential evidence only for admin, coordinator, reviewer, auditor or its owner | evidenceQuery |
| POST | `/api/v1/compliance/evidence` | compliance admin, coordinators, evidence owner for their department | evidenceCreate |
| GET | `/api/v1/compliance/evidence/[id]` | as evidence list | - |
| GET | `/api/v1/compliance/evidence/[id]/document` | as evidence get; logged; M25 still enforces its own access | documentQuery |
| POST | `/api/v1/compliance/evidence/[id]/versions` | evidence writers or owner | evidenceVersion |
| POST | `/api/v1/compliance/evidence/[id]/submit` | evidence writers or owner | expectedVersion |
| POST | `/api/v1/compliance/evidence/[id]/review` | reviewer, coordinators; never the submitter or owner | evidenceReview |
| POST | `/api/v1/compliance/evidence/[id]/links` | evidence writers or owner | evidenceLink |
| DELETE | `/api/v1/compliance/evidence-links/[id]` | evidence writers or owner | - |
| POST | `/api/v1/compliance/evidence/[id]/reassign` | coordinators, or the current owner | evidenceReassign |
| POST | `/api/v1/compliance/evidence/[id]/replace` | evidence writers or owner | evidenceReplace |
| POST | `/api/v1/compliance/evidence/[id]/archive` | compliance admin, coordinators | reasonBody |
| GET | `/api/v1/compliance/templates` | compliance duty holders | - |
| POST | `/api/v1/compliance/templates` | compliance admin, coordinators (school-wide) | templateCreate |
| POST | `/api/v1/compliance/templates/[id]/retire` | compliance admin, coordinators | - |
| GET | `/api/v1/compliance/assessments` | duty holders; assignees see their items | assessmentsQuery |
| POST | `/api/v1/compliance/assessments` | compliance admin, coordinators | assessmentCreate |
| GET | `/api/v1/compliance/assessments/[id]` | as assessments list | - |
| POST | `/api/v1/compliance/assessments/[id]/open` | compliance admin, coordinators | - |
| POST | `/api/v1/compliance/assessments/[id]/complete` | compliance admin, coordinators | expectedVersion |
| POST | `/api/v1/compliance/assessments/[id]/cancel` | compliance admin, coordinators | reasonBody |
| POST | `/api/v1/compliance/assessments/[id]/approve` | signatory/compliance admin who neither created nor completed it; campus sign-off first | approve |
| POST | `/api/v1/compliance/assessments/[id]/comments` | anyone who can see the assessment | comment |
| GET | `/api/v1/compliance/assessments/compare` | report holders for both campuses | compareQuery |
| POST | `/api/v1/compliance/assessment-items/[id]/assign` | compliance admin, coordinators | itemAssign |
| POST | `/api/v1/compliance/assessment-items/[id]/respond` | the assignee, or coordinators/evidence owners | itemRespond |
| POST | `/api/v1/compliance/assessment-items/[id]/review` | reviewer, auditor, coordinators; never the responder | itemReview |
| GET | `/api/v1/compliance/schedules` | compliance admin, coordinators, auditor | - |
| POST | `/api/v1/compliance/schedules` | compliance admin, coordinators | scheduleCreate |
| POST | `/api/v1/compliance/schedules/[id]/end` | compliance admin, coordinators | - |
| GET | `/api/v1/compliance/findings` | duty holders; owners see their own | findingsQuery |
| POST | `/api/v1/compliance/findings` | admin, coordinators, reviewer, auditor | findingCreate |
| GET | `/api/v1/compliance/findings/[id]` | as findings list | - |
| PATCH | `/api/v1/compliance/findings/[id]` | finding writers; closed findings are never edited | findingUpdate |
| POST | `/api/v1/compliance/findings/[id]/root-causes` | finding writers | rootCause |
| POST | `/api/v1/compliance/findings/[id]/escalate` | finding writers | reasonBody |
| POST | `/api/v1/compliance/findings/[id]/close` | verifiers; never the finding owner | findingClose |
| POST | `/api/v1/compliance/findings/[id]/reopen` | verifiers | reasonBody |
| POST | `/api/v1/compliance/findings/[id]/actions` | admin, coordinators, evidence owners | actionCreate |
| GET | `/api/v1/compliance/actions` | as findings list | actionsQuery |
| GET | `/api/v1/compliance/actions/[id]` | as findings list | - |
| POST | `/api/v1/compliance/actions/[id]/progress` | the action owner or action writers | actionProgress |
| POST | `/api/v1/compliance/actions/[id]/complete` | the action owner or action writers | actionComplete |
| POST | `/api/v1/compliance/actions/[id]/verify` | verifiers; never the owner, completer or creator | actionVerify |
| POST | `/api/v1/compliance/actions/[id]/extend` | action writers | actionExtend |
| POST | `/api/v1/compliance/actions/[id]/cancel` | verifiers | reasonBody |
| GET | `/api/v1/compliance/risks` | duty holders; owners see their own | risksQuery |
| POST | `/api/v1/compliance/risks` | admin, coordinators, evidence owners | riskCreate |
| GET | `/api/v1/compliance/risks/[id]` | as risks list | - |
| PATCH | `/api/v1/compliance/risks/[id]` | risk writers or the risk owner | riskUpdate |
| POST | `/api/v1/compliance/risks/[id]/decision` | signatory/compliance admin; never the risk owner or creator | riskDecide |
| POST | `/api/v1/compliance/risks/[id]/links` | risk writers | riskLink |
| GET | `/api/v1/compliance/calendar` | any staff; entries limited to records the person may see | calendarQuery |
| GET | `/api/v1/compliance/sources` | compliance admin, coordinators, evidence owner, auditor | - |
| GET | `/api/v1/compliance/sources/[module]/summary` | as sources; aggregates only; M34 refused | sourceQuery |
| GET | `/api/v1/compliance/reports` | report holders (campus-limited); export needs the export capability | reportQuery |
| GET | `/api/v1/compliance/audit-trail` | compliance admin, internal auditor | auditQuery |

Screens and states to cover (all of them need loading, empty, error, denied (403, show a neutral "not available to you") and not found (404) states):

1. **Compliance home** from `dashboard` and `duties/me`: counts the person may see; if the person has no duty show only their own assigned items.
2. **Frameworks**: list, detail with versions, standards tree, score levels, scopes, applicability preview, publish and return controls with the maker-checker hint; adoption list with renew, withdraw and a "record external outcome" form (copy must say it is a recorded statement, not verified).
3. **Obligations**: list with derived status chips (never offer `expired` or `overdue` as a choice), detail, requirement links, submissions record (copy: "recorded by a person, not sent by the system"), sign-off.
4. **Evidence register**: list, detail, version history, document view (logged), links, reviewer queue, replace and archive. Show "submitted" and "approved" distinctly; never show an upload as verified.
5. **Assessments**: templates, schedules, assessment detail with items, respond and review, comments, complete, approve, compare.
6. **Findings and actions**: lists, detail with root causes, actions with progress, complete, verify, extend, cancel; escalation shown read only.
7. **Risk register**: list, detail, versions, decision, links.
8. **Calendar**, **Sources** (aggregates only, no M34 tile), **Reports** (all kinds, export), **Audit trail** (admin and auditor), **Duties** (principal and super admin).

Dependencies for Neon: none outside this module's routes. A document picker for evidence must use the existing M25 routes. No push, SMS or email is sent by this module.

## 13. Tests and results (all run on this branch)

| Check | Command | Result |
|---|---|---|
| PGlite database (42 tests: duties and self-grant, frameworks and versions, maker-checker, adoption, obligations, evidence rules and refusals, assessments and scoring, findings, actions, risks, calendar, sources, reports, sweep, tenant isolation) | `npx vitest run tests/db/accreditation-compliance-m37.test.ts` | PASS 42/42 |
| Unit (identity from session, strict shapes, refusal mapping, route scan, cron 401) | `npx vitest run tests/unit/accreditation-compliance-m37.test.ts` | PASS 10/10 |
| Real PostgreSQL 17 concurrency (7 tests: migration replay and lock-down, append-only, evidence decision race, idempotency race, publish race, sign-off and verify races, sweep twice) | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/accreditation-compliance-m37-concurrency.pg.test.ts` | PASS 7/7 (own disposable local server, stopped afterwards) |
| Migration guard (494 scoped tables) | `npx vitest run tests/security/migrations-guard.test.ts` | PASS |
| Migration versions | `node scripts/check-migration-versions.mjs` | PASS (95 distinct, 0 problems) |
| TypeScript | `npx tsc --noEmit` | PASS |
| ESLint (new code and tests, `--max-warnings 0`) | `npx eslint lib/modules/compliance app/api/v1/compliance app/api/cron/compliance tests/db/accreditation-compliance-m37*.ts tests/unit/accreditation-compliance-m37.test.ts` | PASS |
| Production build | `npx next build` (temporary Turbopack root, reverted) | PASS |
| Full suite | `npx vitest run` | 3662 passed, 175 skipped, **6 failed**: all baseline (desk-modules-services SLA overdue, hero-studio stylesheet, site-nonce-navigation menu, 2 site-phone-header, financial-intelligence-3b "flags a large refund"); identical to the untouched M36 base. No M37 test fails. |
| Hosted Supabase, any regulator or accreditation body, real delivery | not run | **EXTERNALLY UNVERIFIED** |

Defects found while testing and fixed: NULL visibility results bypassed denial checks (coalesce added in four helpers); a variable shadowed a table alias in the sweep; a template with no levels violated its check; version submit skipped the max-score check on standard level leaves; a rejected evidence item could be resubmitted onto its decided version (now needs a new version); jsonb array arguments were mangled by the PGlite adapter (see section 11).

## 14. Open items before use

1. Hosted migration not applied; run the migration chain on a staging database before enabling.
2. Add the cron line from `docs/DEPLOY_MILESWEB.md` (daily, `30 1 * * *`).
3. A principal or super admin must give the first `compliance_admin` duty to someone else, and a second one for publication (a principal cannot grant it to themselves; publication needs a different compliance admin than the author and submitter).
4. No regulator integration exists; submissions and outcomes are recorded by people and are **EXTERNALLY UNVERIFIED**.
5. M29 has no compliance workflow contract; M26 is not integrated.
6. Deciding what counts as "approved evidence" for a given framework is the school's policy; the module only enforces that a second person decides.
