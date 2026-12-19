# Module 14 — Recruitment & Employee Lifecycle: final report

Branch `feat/m14-recruitment-agent02` · backend only · synthetic data only · no production access, no deployment, no PR, no merge.

**Verdict: BACKEND COMPLETE** for the scope below, with the external-system limits listed under *Known limitations* (Module 13/18/25/27/28/37 and background-check vendors are integrated through documented, fail-safe adapter contracts; none of them exists in this repository, so none is claimed as integrated).

Base: `9756769` (the commit the Module 13 worktree and the main checkout branch point at). No other "approved common integration baseline" ref was visible in the repository, so this is the base I used.

## 1. Capabilities (the 16 requested areas)

| # | Area | Where |
|---|---|---|
| 1 | Workforce planning, hiring requirements, vacancy requisitions | `rec_workforce_plans`, `rec_requisitions`; plan approval; headcount caps enforced under a lock |
| 2 | Department / designation / position plans | plan unique per (year, department, designation); requisitions must match their plan |
| 3 | Job descriptions, postings, application forms | versioned, author ≠ approver, frozen once approved; postings need approved requisition + JD + form |
| 4 | Candidate profiles, CRM, application tracking | `rec_candidates`, `rec_applications`, append-only `rec_application_events`, source report |
| 5 | Resume/document metadata, secure uploads | `rec_candidate_documents`: private keys only (no URLs), sha256, size/MIME limits, review; keys issued per candidate |
| 6 | Screening, filtering, shortlisting, rejection | `screen_rec_applications`, transition table, reason codes, optimistic locking |
| 7 | Interviews, panels, feedback, scorecards | versioned scorecard templates, panel clash/referrer rules, blind scoring, immutable scorecards |
| 8 | Assessments, tests, configurable scoring | versioned templates with criteria; range-checked scoring; waiver by a second person |
| 9 | Offers, salary proposals, approval, acceptance/rejection | `rec_offers`: salary components, band check, vacancy reservation, configurable chain (+ extra level above a threshold), release token, accept/decline, expiry sweep |
| 10 | Background verification, references | `rec_verification_checks` (consent-gated, adverse findings decided by someone else), `rec_references` |
| 11 | Candidate communication / interview notifications via Module 18 | `rec_outbox` (consent-checked, idempotent, leased claims, retry, dead letter) — delivery is Module 18's; see limitations |
| 12 | Joining workflow, document checklist, pre-employment verification | `rec_joinings`, `rec_joining_items` (configurable checklist, documents must be accepted) |
| 13 | Onboarding handoff to Module 13 | `rec_onboarding_handoffs`, contract `recruitment-onboarding-handoff.v1` (section 4) |
| 14 | Withdrawal, closure, talent pool | `withdraw_rec_application`, `close_rec_requisition`, `rec_talent_pool` (consent, expiry, search without contact details) |
| 15 | Analytics: vacancy status, hiring cost, time-to-hire | `rec_vacancy_status`, `rec_funnel`, `rec_time_to_hire`, `rec_hiring_cost`, `rec_source_report` (aggregates, no personal data) |
| 16 | Audit history, configurable approvals, reports | every action audited through `private.audit`; `rec_approvals` evidence; `rec_settings`; `GET …/reports/summary` |

Nothing school-specific is hard-coded. Every policy is a per-tenant setting with a default (`rec_settings`, validated): approval chains, extra offer level above an amount, mandatory assessment, interview before offer, minimum panel size, blind scoring, offer validity, retention periods, required verification kinds, joining checklist, per-candidate application limit.

## 2. Migrations (new; no earlier migration was edited)

- `20261220000060_recruitment_planning_candidates_interviews.sql` — helpers, settings, approvals, plans, requisitions, JDs, forms, postings, candidates + consent/documents/access log/tokens, applications + events, screening, assessments, interviews, panels, scorecards, RLS, and the retirement of the legacy `convert_candidate_to_staff`.
- `20261220000061_recruitment_offers_verification_handoff.sql` — adapters, Module 18 outbox, offers, verification, references, joining, Module 13 handoff, talent pool, costs, analytics, retention/erasure, RLS.

30 new tenant tables, all with `tenant_id uuid not null references tenants`, a tenant-leading index/PK, `ENABLE` + `FORCE` row level security, composite `(tenant_id, id)` foreign keys (a row cannot point at another tenant's parent), and no DML grants to any application role. The migrations guard (`tests/security/migrations-guard.test.ts`) now lists them (tenant-scoped count 190 → 220).

Legacy `job_openings` / `job_applications` are left in place. `public.convert_candidate_to_staff` (which wrote `staff_profiles` directly — a competing employee path) now refuses with `P0422`; its already-converted replay still returns the existing staff id. The legacy service/route maps that to HTTP 410.

## 3. Security and privacy design

- **Writes only through service-role-only SECURITY DEFINER functions** (`set search_path = ''`, `revoke … from public, anon, authenticated`). Authenticated users get `SELECT` through policies only.
- **Candidate personal data is not selectable by any role**, including `service_role`: `rec_candidates`, `rec_candidate_documents`, `rec_candidate_tokens`, `rec_references`, `rec_onboarding_handoffs` have no select grant. Contact details leave only through `read_rec_candidate`, which requires a purpose (5–200 chars) and writes an append-only `rec_candidate_access_log` row (reader, kind, purpose, time) visible to the principal only.
- **Interviewers get a pseudonymous view** (`panel_view_rec_application`): candidate code, qualification, experience, form answers; no name/email/phone. Each view is logged. Colleagues' scorecards stay hidden until the viewer has submitted their own (when `blind_scoring`).
- **Maker-checker everywhere**: requester ≠ approver for requisitions, offers, handoffs, plans; JD/form/template author ≠ approver; adverse verification reviewed by someone other than the recorder; assessment waiver by someone other than the assigner; cost void by someone other than the recorder; offer author cannot record the candidate's response. A person cannot approve two levels of one chain. Approvals are immutable rows (`rec_approvals`).
- **Consent** is an append-only history per purpose (processing, communication, talent_pool, background_check). Applications, talent pool, communication and background checks each require their consent; withdrawing processing consent withdraws open applications.
- **Retention / erasure**: `run_rec_retention` (dry-run first) anonymises candidates whose `retention_until` has lapsed and who have nothing in flight; hired candidates are never touched (their record belongs to Module 13). `erase_rec_candidate` serves data-subject requests and refuses while an offer/verification/joining is in progress. Both return the storage keys to delete (Module 25 deletes the files).
- **Candidate-facing access** is one route (`POST …/offers/respond`): a single-use, expiring, 256-bit token whose SHA-256 is the only thing stored; per-IP rate limited; tenant derived from the token; a wrong token reveals nothing. The plain token is returned once to staff at offer release.
- Free text is rejected if it contains markup/script patterns or control characters; keys that are URLs, absolute paths or contain `..` are rejected in the database and in the service.
- Nothing is logged with personal content; audit metadata carries codes and ids only.

## 4. Module 13 onboarding contract — `recruitment-onboarding-handoff.v1`

Module 14 never creates an employee. A candidate becomes an employee only when Module 13 acknowledges an approved handoff.

1. `POST …/applications/{id}/handoff` (permission `rec:joining_manage`): requires stage `joining`, joining checklist `ready`, an accepted offer, an approved requisition with an unfilled vacancy. Idempotent: an existing live handoff for the application is returned. Idempotency key: `rec-handoff:<application_id>:<n>` (n increments only after a rejected/cancelled/dead handoff).
2. `POST …/handoffs/{id}/decision` (`rec:handoff_approve`, principal-only; level roles from setting `handoff_chain`, default principal/super_admin; requester cannot approve). On approval the payload is rebuilt from the final verified state and frozen with its `payload_sha256`.
3. Delivery worker: `POST …/handoffs/claim` (`rec:adapter_manage`) claims approved/failed handoffs with a lease using `FOR UPDATE SKIP LOCKED`; nothing is claimed unless the `employees.m13` adapter is registered `available` (otherwise the response says `adapter: unavailable`). Expired leases are reclaimed.
4. Module 13 creates its employee **idempotently on `idempotency_key`**, then acknowledges: `POST …/handoffs/{id}/ack {m13_employee_ref, payload_sha256}`. The hash must match the delivered payload. Exactly once: the same reference replays, a different reference is refused (`P0409`), one employee reference cannot be used by two handoffs. Acknowledgement moves the application to `hired`, increments the requisition's `filled_count` (closing it and its postings when full) and emits `recruitment.candidate.hired`.
5. Failure: `POST …/handoffs/{id}/fail` backs off exponentially; after 6 attempts the handoff is `dead` and a principal can `requeue` it with a note.

Payload (`contract`, `tenant_id`, `candidate{candidate_id,candidate_code,full_name,email,phone,qualification,experience_years}`, `position{requisition_id,requisition_code,department,designation,staff_category,employment_type,campus_ref}`, `offer{offer_id,offer_code,joining_date,ctc_paise,components[],accepted_at}`, `verification[{kind,status}]`, `joining_documents[{item,status,document_m25_ref,document_id}]`). Contact details are included because Module 13 needs them; the payload lives in a table nobody can select and is returned only by the claim function. A version change means a new contract id (the column is constrained to `v1`).

## 5. Permissions (`rec:*`, added to `lib/auth/rbac.ts`)

- **Principal / super_admin only**: `rec:plan_approve`, `rec:requisition_approve`, `rec:template_approve`, `rec:offer_approve`, `rec:handoff_approve`, `rec:adapter_manage`, `rec:retention_run`.
- **Management (admin_staff and above)**: `rec:read`, `plan_manage`, `requisition_manage`, `posting_manage`, `candidate_manage`, `candidate_pii`, `screen`, `interview_manage`, `interview_score`, `assessment_manage`, `offer_manage`, `verification_manage`, `joining_manage`, `talent_manage`, `reports_read`, `cost_manage`, `comms_manage`, `template_manage`.
- **Teacher**: `rec:interview_score` only (pseudonymous panel view + own scorecard).
- Parents, students, accountants and trustees: none. The plugin manifest `core.hr` declares all of them and the ten `recruitment.*` events.

The route layer checks the permission; the database re-checks the people rules (who may decide, who may not decide twice) from the tenant membership roles, so a route mistake cannot bypass maker-checker.

## 6. APIs (`app/api/v1/recruitment/hiring/…`, 82 handlers; the old `openings`/`applications` routes remain)

All are `tenantRoute` handlers (same-origin writes, session, active membership, plugin entitlement) except the one documented public route.

| Method | Path | Permission |
|---|---|---|
| PUT | `/api/v1/recruitment/hiring/adapters/[key]` | `rec:adapter_manage` |
| GET | `/api/v1/recruitment/hiring/applications` | `rec:read` |
| POST | `/api/v1/recruitment/hiring/applications` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/assessments` | `rec:assessment_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/handoff` | `rec:joining_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/interviews` | `rec:interview_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/joining-ready` | `rec:joining_manage` |
| PUT | `/api/v1/recruitment/hiring/applications/[id]/joining/[item]` | `rec:joining_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/messages` | `rec:comms_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/move` | `rec:screen` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/offers` | `rec:offer_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/references` | `rec:verification_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/verification` | `rec:verification_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/verification-complete` | `rec:verification_manage` |
| POST | `/api/v1/recruitment/hiring/applications/[id]/withdraw` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/assessment-templates` | `rec:template_manage` |
| POST | `/api/v1/recruitment/hiring/assessment-templates/[id]/approve` | `rec:template_approve` |
| POST | `/api/v1/recruitment/hiring/assessments/[id]/score` | `rec:assessment_manage` |
| POST | `/api/v1/recruitment/hiring/assessments/[id]/waive` | `rec:assessment_manage` |
| POST | `/api/v1/recruitment/hiring/candidates` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/consent` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/documents` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/erase` | `rec:retention_run` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/prepare-upload` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/read` | `rec:candidate_pii` |
| DELETE | `/api/v1/recruitment/hiring/candidates/[id]/talent-pool` | `rec:talent_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/talent-pool` | `rec:talent_manage` |
| POST | `/api/v1/recruitment/hiring/candidates/[id]/tokens` | `rec:candidate_manage` |
| POST | `/api/v1/recruitment/hiring/costs` | `rec:cost_manage` |
| POST | `/api/v1/recruitment/hiring/costs/[id]/void` | `rec:cost_manage` |
| POST | `/api/v1/recruitment/hiring/documents/[id]/review` | `rec:screen` |
| POST | `/api/v1/recruitment/hiring/forms` | `rec:template_manage` |
| POST | `/api/v1/recruitment/hiring/forms/[id]/approve` | `rec:template_approve` |
| GET | `/api/v1/recruitment/hiring/handoffs` | `rec:joining_manage` |
| POST | `/api/v1/recruitment/hiring/handoffs/[id]/ack` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/handoffs/[id]/decision` | `rec:handoff_approve` |
| POST | `/api/v1/recruitment/hiring/handoffs/[id]/fail` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/handoffs/[id]/requeue` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/handoffs/claim` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/interviews/[id]/cancel` | `rec:interview_manage` |
| POST | `/api/v1/recruitment/hiring/interviews/[id]/complete` | `rec:interview_manage` |
| GET | `/api/v1/recruitment/hiring/interviews/[id]/panel-view` | `rec:interview_score` |
| POST | `/api/v1/recruitment/hiring/interviews/[id]/reschedule` | `rec:interview_manage` |
| POST | `/api/v1/recruitment/hiring/interviews/[id]/respond` | `rec:interview_score` |
| POST | `/api/v1/recruitment/hiring/interviews/[id]/scorecard` | `rec:interview_score` |
| POST | `/api/v1/recruitment/hiring/job-descriptions` | `rec:template_manage` |
| POST | `/api/v1/recruitment/hiring/job-descriptions/[id]/approve` | `rec:template_approve` |
| GET | `/api/v1/recruitment/hiring/lists/[what]` | `rec:read` |
| POST | `/api/v1/recruitment/hiring/offers/[id]/decision` | `rec:offer_approve` |
| POST | `/api/v1/recruitment/hiring/offers/[id]/release` | `rec:offer_manage` |
| POST | `/api/v1/recruitment/hiring/offers/[id]/response` | `rec:offer_manage` |
| POST | `/api/v1/recruitment/hiring/offers/[id]/withdraw` | `rec:offer_manage` |
| POST | `/api/v1/recruitment/hiring/offers/expire` | `rec:offer_manage` |
| POST | `/api/v1/recruitment/hiring/offers/respond` | `public (token)` |
| POST | `/api/v1/recruitment/hiring/outbox/[id]/complete` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/outbox/claim` | `rec:adapter_manage` |
| POST | `/api/v1/recruitment/hiring/plans` | `rec:plan_manage` |
| POST | `/api/v1/recruitment/hiring/plans/[id]/approve` | `rec:plan_approve` |
| POST | `/api/v1/recruitment/hiring/postings` | `rec:posting_manage` |
| POST | `/api/v1/recruitment/hiring/postings/[id]/close` | `rec:posting_manage` |
| POST | `/api/v1/recruitment/hiring/postings/[id]/publish` | `rec:posting_manage` |
| POST | `/api/v1/recruitment/hiring/references/[id]/result` | `rec:verification_manage` |
| GET | `/api/v1/recruitment/hiring/reports/cost` | `rec:reports_read` |
| GET | `/api/v1/recruitment/hiring/reports/funnel` | `rec:reports_read` |
| GET | `/api/v1/recruitment/hiring/reports/sources` | `rec:reports_read` |
| GET | `/api/v1/recruitment/hiring/reports/summary` | `rec:reports_read` |
| GET | `/api/v1/recruitment/hiring/reports/time-to-hire` | `rec:reports_read` |
| GET | `/api/v1/recruitment/hiring/reports/vacancies` | `rec:reports_read` |
| POST | `/api/v1/recruitment/hiring/requisitions` | `rec:requisition_manage` |
| POST | `/api/v1/recruitment/hiring/requisitions/[id]/close` | `rec:requisition_manage` |
| POST | `/api/v1/recruitment/hiring/requisitions/[id]/decision` | `rec:requisition_approve` |
| POST | `/api/v1/recruitment/hiring/requisitions/[id]/submit` | `rec:requisition_manage` |
| POST | `/api/v1/recruitment/hiring/retention` | `rec:retention_run` |
| POST | `/api/v1/recruitment/hiring/scorecard-templates` | `rec:template_manage` |
| POST | `/api/v1/recruitment/hiring/scorecard-templates/[id]/approve` | `rec:template_approve` |
| POST | `/api/v1/recruitment/hiring/screening` | `rec:screen` |
| GET | `/api/v1/recruitment/hiring/settings` | `rec:read` |
| PUT | `/api/v1/recruitment/hiring/settings` | `rec:plan_approve` |
| GET | `/api/v1/recruitment/hiring/talent-pool` | `rec:talent_manage` |
| POST | `/api/v1/recruitment/hiring/verification/[id]/adverse` | `rec:offer_approve` |
| POST | `/api/v1/recruitment/hiring/verification/[id]/result` | `rec:verification_manage` |
| POST | `/api/v1/recruitment/hiring/verification/[id]/waive` | `rec:offer_approve` |


Service layer: `lib/modules/recruitment/hiring.ts` (zod validation, permission gate, error mapping `P0404→404, P0409→409, P0414→409 locked, P0422→422, 42501→403, 22023→422`).

## 7. Test evidence

Run on the final tree (`npx vitest run` with a local throwaway PostgreSQL 17.12 on port 54329 for the real-database tests; that cluster was started and stopped by me and the user's own PostgreSQL service was not touched):

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx eslint lib app tests` | clean |
| Module 14 pipeline (PGlite): config, plans, requisitions, JD/forms/postings, candidates/consent/documents, applications, screening, assessments, interviews/scorecards | 21 passed |
| Module 14 hiring (PGlite): offers, token response, verification, joining, handoff, retries, outbox, talent pool, cost/analytics, retention, erasure, legacy path | 16 passed |
| Module 14 privacy / RLS / cross-tenant / service layer / authorization matrix (PGlite) | 22 passed |
| Module 14 concurrency on **real PostgreSQL 17.12**, 8 separate connections | 11 passed (3 consecutive runs) |
| Migrations guard (every table: forced RLS, tenant-leading index, no anon grants, no write grants) | 243 passed |
| API guard (every route behind `tenantRoute`; the public offer route is allow-listed and checked) | 29 passed |
| Full repository suite | 85 files; 1588 tests: **1587 passed, 1 failed, 0 skipped** |

The one failure is `tests/desk-modules-services.test.ts` › complaints › "overdue: lists open tickets past their SLA with an escalation level". It is pre-existing: it fails identically on an untouched `9756769`/main, is unrelated to recruitment, and I did not modify it.

Without `REC_PG_URL`/`M9_PG_URL` the 11 real-PostgreSQL tests are skipped (they never touch a non-local server).

What the tests prove, specifically:
- **Idempotency/concurrency (real PG)**: the same application key from 8 connections → exactly one application and 7 replays; a different key for the same posting loses with `P0409`; same-email registration → one candidate; 6 concurrent requisitions against a plan with room for 2 → exactly 2; two principals racing one approval → one approval; five parallel interviews sharing a panelist and an hour → exactly one; five parallel offers for one vacancy → exactly one; the same offer token from 8 connections → one acceptance, one verification check, one event; 8 handoff workers over 6 handoffs → each claimed exactly once; parallel acknowledgements fill the vacancy once and never record two employees for one handoff; parallel outbox claims never overlap; parallel retention runs anonymise each candidate once.
- **Defects the tests found and I fixed**: a `NULL` comparison that let an *undecided adverse verification* pass completion; a replay race on the application idempotency key (the loser got `P0409` instead of the replay); panelist double-booking and plan-headcount races under concurrent calls (now serialised with advisory locks taken in a fixed order).

## 8. Known limitations (stated, not hidden)

1. **External modules are not in this repository.** Modules 13 (employees), 18 (communications), 25 (documents), 27 (identity), 28 (campus hierarchy), 37 (compliance) and background-check vendors are reached through `rec_external_adapters` (`employees.m13`, `comms.m18`, `documents.m25`, `identity.m27`, `campus.m28`, `compliance.m37`, `background.verify`), default **unavailable**. The handoff and outbox claim functions return `adapter: unavailable` and hand out nothing until a tenant's adapter is set `available`. No integration is simulated or claimed: the handoff and outbox contracts are specified and tested against a synthetic caller only. `campus_ref` is an unvalidated Module 28 reference until that adapter exists. Module 37 compliance checks are not implemented here.
2. **File upload bytes are not handled by this module.** It issues a private object key per candidate, validates and records metadata (hash, size, MIME, review). Writing the bytes to storage (Module 25 / Supabase Storage) and virus scanning are not verified here.
3. **No Supabase-hosted verification.** Tests run on PGlite and a local PostgreSQL 17.12. Supabase Auth, hosted RLS behaviour and Storage are unverified. PGlite results are not a claim of Supabase compatibility.
4. The public offer route's rate limiter is in-memory (per instance); a multi-instance deployment needs a shared limiter. The 256-bit token is the real protection.
5. No scheduled job runner exists in the repository: `expire_rec_offers`, `run_rec_retention` and the outbox/handoff workers are callable endpoints/functions that a scheduler must invoke. Time-to-hire uses calendar days.
6. Candidates cannot self-register through a public posting page (staff-assisted intake and token-based candidate responses are implemented; a public application portal would be a frontend plus a second public route and was out of scope).
7. `rec_postings.channel = public` stores the slug only; no public listing endpoint exists.
8. The legacy `job_openings`/`job_applications` pages continue to work for legacy data; they are not migrated into the new tables.
9. Not done: salary-structure creation (Module 13), payroll, leave, and any frontend.

## 9. Final commit

The implementation commit and the commit containing this report are named in the hand-over message and on the branch tip; this file cannot contain the SHA of the commit that includes it. `git log -1 feat/m14-recruitment-agent02` is the frozen tip.

Implementation commit: `<<IMPL_SHA>>`
