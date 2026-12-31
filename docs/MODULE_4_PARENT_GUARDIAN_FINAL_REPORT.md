# Module 4 — Parent & Guardian Management: final report

Branch `feat/m04-parent-guardian-agent02`, built from the approved baseline `9756769`. Backend and database only. Synthetic data only. No production or hosted Supabase access, no real notifications, no deployment, no PR, no merge.

**Verdict: BACKEND COMPLETE** for everything Module 4 owns. Capabilities that depend on other modules (3, 18, 25, 27, 34, 37) are built as documented, versioned, fail-closed adapters and are not simulated. See "Outstanding dependencies".

Final commit SHA: recorded in the hand-over message (a commit cannot contain its own SHA).

## 1. What was built

| Area (the 18 in the brief) | Where |
|---|---|
| Guardian, household and family profiles; many guardians per child, many children per family | `guardians`, `student_guardians` (extended), `fam_households`, `fam_household_members`, `fam_student_relations` |
| Verified relationships, evidence and approval | `request_guardian_link`, `add_relationship_evidence`, `review_relationship_evidence`, `decide_guardian_link`, `revoke_guardian_link`, `fam_link_events` (append-only history) |
| Custody, court restrictions, access limits | `fam_custody_orders`, `fam_custody_restrictions`; kinds `no_contact`, `no_pickup`, `supervised_pickup`, `no_info_access`, `no_portal`, `category_block` |
| Primary / secondary designation | `set_guardian_designation` (one primary per child, explicit replace) |
| Emergency contacts, authorised pickup | `save_fam_emergency_contact`, `request/decide/revoke_fam_pickup_person`, `check_fam_pickup` |
| Per-category access (attendance, results, report cards, fees, health, timetable, homework, communications, transport, emergency, pickup) | `fam_access_grants`, `set_guardian_access`, `private.fam_access_reason`, `authorize_guardian_access` |
| Granular consent, history, expiry, renewal, revocation, digital requests | `fam_consent_notices`, `fam_consent_requests`, `fam_consents` (hash-chained ledger), `fam_consent_state`; `request/respond/record_offline/revoke/check_fam_consent`, `verify_fam_consent_chain` |
| Communication and language preferences | `fam_comm_prefs`, `set_fam_comm_prefs` |
| Notifications and acknowledgement (Module 18 contract) | `fam_dispatches`, `send_fam_notice`, `claim_fam_dispatches`, `complete_fam_dispatch`, `acknowledge_fam_dispatch` |
| Portal authorisation and access history | `authorize_guardian_access`, `list_guardian_children`, `list_my_family_items`, `fam_access_log` |
| Duplicate resolution | `scan_fam_duplicates`, `dismiss_fam_duplicate`, `request_fam_merge`, `decide_fam_merge` |
| Safeguarding, restrictions, disputes | `fam_cases`, `fam_case_events`, `open/escalate/resolve_fam_case`, protective hold, `claim_fam_safeguarding_handoffs` (Module 34 contract) |
| Audit, privacy, reports | `private.audit` rows (ids only), `fam_family_report` (aggregate), forced RLS |
| Intelligence | `fam_intel_feed`, `publish_fam_insights`, `lib/modules/family-guardian/insights.ts` |

Totals: 4 migrations (2,673 lines), 23 new tenant-scoped `fam_*` tables, 68 public service-role-only functions, 68 route files (70 handlers) under `app/api/v1/family/guardians/`, a permission-checked service (`lib/modules/family-guardian/service.ts`), and 26 new `fam:*` permissions.

## 2. Migrations

| File | Content |
|---|---|
| `20261221000070_guardian_relationships_custody_access.sql` | helpers, 15 tables, `student_guardians` extension, category-aware RLS on existing parent policies |
| `20261221000071_guardian_workflow_rpcs.sql` | link, evidence, custody, emergency, pickup, household, case and portal RPCs |
| `20261221000072_guardian_consent_communication_resolution.sql` | consent, communication, duplicates, merges, contracts, report |
| `20261221000073_guardian_intelligence_feed.sql` | intelligence feed, portal reads, least-privilege hardening of every `fam_*` table |

Existing objects changed (all additive or tightening): `student_guardians` gained verification, designation, access-state and version columns and a widened `relationship` check; existing rows are backfilled as `verified` / `legacy`, so enrolment and old tests behave as before. `private.is_guardian_of` is now category-neutral and requires a verified, undisputed, unsuspended link. These parent policies were re-created per category: attendance, exam marks (results), report cards, fee payment orders, homework submissions, student health profiles, infirmary visits. `student_guardians_select_parent` now exposes only the parent's own link row.

## 3. Security design

- Every write is a `SECURITY DEFINER` function with `search_path = ''`, executable by `service_role` only. Each re-checks the actor's role against `tenant_memberships` in the database, so a bug in the service layer cannot grant authority.
- `service_role` itself has SELECT only on `fam_*` tables (migration 073). Direct insert, update, delete and truncate are revoked, so the consent ledger, link history, case history and access log cannot be changed even with a stolen server key. This was found by a test and fixed (the default Supabase grants gave `service_role` full rights).
- Forced RLS, `tenant_id` with composite tenant foreign keys on every table. Custody orders, restrictions and cases are readable by principals only. A parent sees only their own link row.
- A guardian never gets blanket access: `authorize_guardian_access` and the RLS helper require a verified, undisputed, unsuspended link, no applicable custody restriction, no protective hold (for pickup and consent), and a grant for the requested category. Denials are returned with a reason and logged.
- Maker-checker everywhere it matters: link verification, evidence review, custody activation and ending, notice publishing, pickup approval, merges, case resolution, lifting a suspension. The requester can never be the decider, and a guardian's own account can never verify, widen or approve anything about their own link.
- Consent: append-only ledger with a per-student hash chain (`verify_fam_consent_chain`), immediate revocation by any verified guardian, grants only from a verified guardian with `can_consent` and an eligible relationship, no public token path (authenticated guardian only), idempotent requests and answers.
- Text is screened for markup and control characters; document references must be private storage keys, never URLs; audit metadata holds ids, never contact details (tested).

## 4. Contracts (versioned)

| Contract | Function | Consumers |
|---|---|---|
| `guardian-relationship.v1` | `get_student_relationships` | Modules 1, 14 |
| `guardian-access.v1` | `authorize_guardian_access` | Modules 9, 19 |
| `guardian-consent.v1` | `check_fam_consent` | Module 2 |
| `guardian-pickup.v1` | `check_fam_pickup` | gate, Module 19 |
| `guardian-contact-plan.v1` | `guardian_contact_plan` | Modules 2, 9, 18 |
| `family-dispatch.v1` | `claim_fam_dispatches` | Module 18 |
| `family-safeguarding-handoff.v1` | `claim_fam_safeguarding_handoffs` | Module 34 |
| `guardian-report.v1` | `fam_family_report` | reports |
| `family-intel-feed.v1`, `family-insights.v1` | `fam_intel_feed`, `publish_fam_insights` | Intelligence Platform |
| `family-event.v1` | domain events | any subscriber |

`fam_contract_info()` lists them with their consumers. Events (ids only): `family.link.*`, `family.consent.granted|denied|revoked`, `family.custody.activated|ended`, `family.case.opened|resolved`, `family.insights.generated`.

## 5. API and permissions

Routes live under `/api/v1/family/guardians/…` (plugin `core.sis`) and are thin wrappers over the service; the groups are settings and adapters, guardians and links, evidence, custody, emergency and pickup, households and siblings, cases and hand-offs, portal (`access/authorize`, `me/*`), consent notices, requests, offline records and revocation, notices and dispatches, duplicates and merges, report and insights. Permissions are `fam:*` in `lib/auth/rbac.ts`: staff (admin_staff and above) manage links, access, pickup, consent and communication; principals alone manage custody, cases, link revocation, settings, adapters, merge approval and notice publishing; parents have `fam:own`, link requests, emergency and pickup requests, consent revocation and communication preferences; teachers can request consent.

## 6. Intelligence

Deterministic, no machine learning and no AI provider, so there is nothing to fall back from: the same data always gives the same output.

- `fam_intel_feed` returns person-free aggregates plus coverage counts. `evaluateFamilyInsights` turns them into insights with evidence, severity, confidence, data window, `data_as_of` and `generated_at`.
- Rules: verification backlog; children without a guardian or primary; consent coverage, expiry wave and revocation spike (per published notice); unacknowledged notices; portal-denial spike against the school's own baseline (median and MAD); guardian probing; refused pickups; custody orders past their end date or ending soon; stale cases; unacknowledged safeguarding hand-offs; duplicate backlog; stale data.
- Insufficient data never produces a score: small cohorts, short baselines, thin samples and unpublished notices are reported as `skipped` with a reason. A missing consent is described as "not consented", never as a refusal.
- Every insight carries `requires_human_approval: true` and names the approved workflow; nothing changes a family record. Publishing stores counts only and emits one `family.insights.generated` event per day.
- Remaining dependency: the shared ops-intelligence engine has a fixed domain list. Registering a `family` domain there needs a change in that module, which I did not make; the feed and event are ready for it.

## 7. Tests (final tree)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | passed, no errors |
| `npx eslint lib app tests` | passed, no findings |
| Full suite (`npx vitest run`), real PostgreSQL enabled | 86 files, 1,578 tests: **1,576 passed, 2 failed, 0 skipped** |
| Module 4 tests | 68 tests in 5 files, all passed: access (24), consent and workflow (16), service and feed (8), insights unit (12), real-PostgreSQL concurrency (8) |
| Real PostgreSQL | PostgreSQL 17.12, local throwaway cluster on port 54329, 8 separate connections; started and stopped by me, data directory deleted; your own PostgreSQL service was not touched |

The two failures are pre-existing and also fail on an untouched checkout of the baseline: `tests/db/financial-intelligence-3b.test.ts` ("flags a large refund as a review prompt…") and `tests/desk-modules-services.test.ts` ("overdue: lists open tickets past their SLA…"). I did not change either.

Covered: relationship verification (self-verification, requester-as-verifier, evidence, idempotency, cross-tenant), designation, per-category access and revocation, suspension, custody (activation maker-checker, per-category blocks, expiry, ending), pickup and emergency contacts, RLS and privileges, forced RLS on all 23 tables, consent lifecycle (publish, request, respond, offline, expiry, revoke, immutability, chain), communication adapter fail-closed, acknowledgement, disputes and protective hold, households, duplicates and merges, contracts, report privacy, audit privacy, service permission gate and error mapping, intelligence accuracy, sufficiency, determinism and false alerts. Concurrency on real PostgreSQL: duplicate link requests, concurrent verification, concurrent primary designation, parallel consent answers and revocations with an unbroken hash chain, dispatch claiming without double delivery, concurrent merge approval, and ledger immutability against the service role.

Skipped: none in the final run. The concurrency suite is skipped automatically when no local `FAM_PG_URL` is set.

## 8. Outstanding dependencies and limitations

- Module 3 (student master), 27 (identity), 18 (delivery), 25 (documents), 34 (specialist safeguarding), 37 (compliance): adapters default to `unavailable` and fail closed. Dispatches queue but are not delivered; contact details are withheld from the contact plan; safeguarding hand-offs are not claimed. Nothing is simulated. The Module 18 test used a test double only to prove the contract.
- Supabase Auth, Storage and hosted-Supabase behaviour are unverified (tests use PGlite and a local PostgreSQL 17 cluster). Document bytes and virus scanning are not handled; only private storage keys and hashes are stored.
- No scheduler: expiry, maintenance (`run_fam_maintenance`, `expire_fam_custody_orders`) and dispatch workers must be invoked by a job runner outside this module.
- No public tokenised consent link; consent answers require the authenticated guardian.
- Custody flags are denormalised onto `can_pickup` and `receives_alerts` and are not restored automatically when a restriction ends; a person re-enables them.
- Protective holds block pickup and consent. Blocking a guardian's data access is done by suspending the link.
- Pre-existing: the enrolment path and some legacy tests still insert `student_guardians` rows directly through the service role; those rows are `verified` by default.
- `ops-intelligence` has no `family` domain yet (see section 6).

## 9. Addendum: four backend contracts for the guardian screens (22 Dec 2026)

Migration `20261221000074_guardian_directory_contracts.sql` (additive; four service-role-only functions, no existing function, table or policy changed) and four route handlers. Same authorization helpers as the rest of the module.

| Contract | Route | Permission | Database function |
|---|---|---|---|
| Guardian directory, paged and searchable | `GET /api/v1/family/guardians?q=&status=&limit=&offset=` | `fam:guardian_manage` | `list_fam_guardians` |
| Communication preferences, read | `GET /api/v1/family/guardians/[id]/preferences` | `fam:comm_prefs` | `get_fam_comm_prefs` |
| Guardian profile update | `PATCH /api/v1/family/guardians/[id]` | `fam:guardian_manage` | `update_fam_guardian` |
| Case notes, read | `GET /api/v1/family/guardians/cases/[id]/notes?kind=&limit=&offset=` | `fam:case_manage` | `list_fam_case_notes` |

- Directory: search by name, email or phone digits (3+); `%` and `_` are literal; default status `active`; 1-100 per page with a total. Returns link counts and whether a login is bound, never the login user id.
- Preferences read: allowed for staff and for the guardian's own login only, the same rule as the existing write; a guardian with no saved row gets the defaults (`is_default: true`, version 0).
- Profile update: only name, phone, email and occupation (anything else is refused). It is not a way around the checked workflows: the login binding, status, merges, links, verification and custody are not touched. Front office or leadership only, never on their own record; merged or inactive records are not editable; a guardian under an open protective hold has contact details frozen; phone or email of a guardian who has an active login can no longer be edited here at all (see section 10); phones stay unique in the school (database unique index, so a race is a conflict too); an optional `expected_updated_at` turns a lost update into a conflict. The audit row lists the changed field names, never the values.
- Case notes read: principals only (the people who can write notes); the case header plus events in time order, without safeguarding hand-off events; every read is audited without the note text.
- Contact details of a guardian with an active login now go through the maker-checker workflow in section 10.

Tests: PGlite `tests/db/family-m04-directory-contracts.test.ts` 22 PASS (paging, search, privacy, role/tenant/self attempts, stale update, hold, binding, notes audit, route contract); real PostgreSQL 17 `tests/db/family-m04-concurrency.pg.test.ts` 10 PASS including migration replay and two new races (same phone, same version); `tests/security` and `tests/db/family*` 334 PASS; `tsc --noEmit` PASS; ESLint on the changed files PASS. Full-suite run and `next build` NOT RUN for this addendum. The frontend branch was not touched.

## 10. Addendum: maker-checker for phone and email changes of guardians with an active login (22 Dec 2026)

Migration `20261221000075_guardian_contact_change_maker_checker.sql` (adds 3 tables, 8 functions; replaces `update_fam_guardian` with the same signature). "Active login" = the guardian is bound to an account that still holds an active parent membership.

**Flow.** (1) A principal requests a change of `phone` or `email` with a reason and the guardian's `expected_updated_at`. (2) The OLD contact is told: an outbox message to the old phone/email and the other channel on file (masked new value only), plus an in-app notice to the guardian's login. The guardian's record is unchanged. (3) A DIFFERENT principal approves or rejects (also with `expected_updated_at`). (4) On approval a 6-digit code is created on the server, stored only as a hash, and queued to the NEW contact; it is never returned by any API. (5) The guardian's own login enters the code (5 attempts, 24 hours). (6) Only then is that one column (`guardians.phone` or `guardians.email`) switched, and the old contact is told it is done.

| Step | Route | Permission | Function |
|---|---|---|---|
| Request | `POST /api/v1/family/guardians/[id]/contact-changes` | `fam:link_revoke` (principals) | `request_fam_contact_change` |
| List / read | `GET .../guardians/contact-changes`, `GET .../contact-changes/[id]` | principals; read also by the guardian (masked) | `list_fam_contact_changes`, `get_fam_contact_change` |
| Decide | `POST .../contact-changes/[id]/decision` | principals | `decide_fam_contact_change` |
| Verify new contact | `POST .../contact-changes/[id]/verify` | the guardian (`fam:own`) | `verify_fam_contact_change` |
| Cancel | `POST .../contact-changes/[id]/cancel` | principals | `cancel_fam_contact_change` |
| Delivery | `POST .../contact-outbox/claim`, `.../contact-outbox/[id]/complete` | `fam:adapter_manage` (the communication worker) | `claim_fam_contact_outbox`, `complete_fam_contact_outbox` |

**Controls.**
- Maker is never checker: enforced in the function (42501) and by a table check constraint (`decided_by <> requested_by`). The guardian cannot decide their own request either.
- The current contact stays exactly as it is, including `updated_at`, until verification succeeds. A request expires after 7 days, the code after 24 hours; an expired request frees the slot for a new one.
- Optimistic concurrency: request and decision both require `expected_updated_at` equal to the guardian's current `updated_at`; activation additionally requires that the current contact still equals the one that was replaced. One open request per guardian and contact (unique index), so racing requests are conflicts.
- Isolation: only `guardians.phone` or `guardians.email` is written. Login binding, status, links, verification, access, custody and consent are never touched; a trigger forbids editing the request after it is made. A protective hold freezes the workflow; phone numbers stay unique in the school.
- History: `fam_contact_change_events` is append-only (update, delete and truncate are refused even for the service role), with a sequence number. It records requested, old contact notified, approved or rejected, verification sent, failed attempts, verified, activated, cancelled and expired, with masked values only; `dpdp_audit_logs` also gets request, approval, activation and cancellation.
- The ordinary profile edit keeps its simple authorization and audit, but refuses phone and email of a guardian with an active login (409, "request a contact change"); names, occupation and contacts of guardians without a login are unchanged.
- The verification code is kept in the outbox only until the worker hands it over or the request is cancelled, then it is scrubbed. The outbox is fail-closed while the `communication` adapter is unavailable.

**Tests.** PGlite `family-m04-contact-change.test.ts` 20 PASS (request, maker-checker, verification, activation, expiry, replay, masking, immutability, outbox); `family-m04-directory-contracts.test.ts` 22 PASS; real PostgreSQL 17 `family-m04-concurrency.pg.test.ts` 15 PASS, including migration replay and: six simultaneous requests (one open), requester racing a second principal (only the second counts, no self-approval recorded), five simultaneous correct codes (one activation, one event), two guardians activating the same phone (one wins, number unique), history immutable on a real server. `tests/security` and all `tests/db/family*` PASS; `tsc` PASS; ESLint 0 errors. Full suite: 2 failures, both present before this work (`desk-modules-services` complaints SLA, `demo/nalanda-seed` operational scanner). `next build` NOT RUN.

**Not built / external.** No real SMS or email is sent: the outbox needs the Module 18 communication worker and an available adapter, which are EXTERNALLY UNVERIFIED. There is no screen for the guardian to enter the code (frontend branch not touched).
