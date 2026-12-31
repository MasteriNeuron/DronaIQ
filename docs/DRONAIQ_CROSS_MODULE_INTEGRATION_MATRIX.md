# DronaIQ — Cross-Module Integration Matrix

Branch `integration/dronaiq-platform-hardening-claude`. Written during the master integration and hardening pass. Everything here was read from the repository and exercised on PGlite
(and, where noted, a local PostgreSQL 17); nothing was run against a hosted database, a real provider, real payments or real messages.

## How to read the status column

| Status | Meaning |
| --- | --- |
| `VERIFIED_CONNECTED` | A real contract exists in the database layer and a test in this repository exercises both sides together. |
| `IMPLEMENTED_NOT_INTEGRATION_TESTED` | Code on both sides exists and each side has its own tests, but no test drives them together. |
| `CONTRACT_ONLY` | A reference column, enum value or documented rule exists, but nothing enforces or consumes it. |
| `MISSING_CONTRACT` | The consumer needs something the source does not offer. |
| `BLOCKED_EXTERNAL_DEPENDENCY` | Needs a provider, hosted service or decision outside this repository. |
| `SECURITY_REMEDIATION_REQUIRED` | An open security gap remains (none are open at the end of this pass; the ones found were fixed and are listed as VERIFIED_CONNECTED with their fix). |

"Newly completed" means this pass added the contract or closed the gap. "Test evidence" names the file under `tests/db/` unless it says otherwise.

## Finding that changes everything below: M4 was not in the line

The M29–M38 branches form one linear lineage built on M16–M28, but **M4 (guardians, custody, contact change) lived on a separate branch** (`feat/m04-parent-guardian-agent02`) and was
never merged. M19, M21, M22 and M35 all ask `private.fam_access_reason` when it exists and fall back to the bare guardian link when it does not, so in the lineage as it stood **custody
orders, disputes, suspended links and protective holds were never consulted**. M4 is now merged into the integration line (merge `9df0a2ea`); M21 now records `guardian_verified` instead of
`guardian_link`. M35 (`feat/m35-extended-day-clubs-neon`, full stack) was also off the lineage and is merged (`dfa50856`).

## Dependencies

### P0 — security boundaries

| # | Source → Consumer | Purpose | Contract | Data crossing | Authorization | Tenant / campus scope | Status | Test evidence | Outstanding |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | M25 documents ← M34 safeguarding case documents | A document linked to a safeguarding case is only as visible as the case | `private.doc_parent_gate` called from `private.doc_decide` (view, download, manage, share) | document id only | `private.sg_level` (lead/work: view, download, manage; read/glass: view, download; never share). Uploader, principal, admin, share grantee: denied | tenant + the case's campus | **VERIFIED_CONNECTED — newly completed** (was a leak: M25 decided from the document row alone) | `platform-document-gate.test.ts` (11, incl. break-glass, named person, other campus, guessed id, 60-second link) | M25 `openShared` (M18 recipient path) still signs a normal-length link. |
| 2 | M25 ← M34 support-record documents | Same, for support plans and accommodations | gate calls `private.sup_doc_scope` | document id | access only where the person can manage the linked support record | tenant, campus | **VERIFIED_CONNECTED — newly completed** | `platform-document-gate.test.ts` | none |
| 3 | M25 ← M38 restricted attachments | A `restricted` ticket attachment needs the restricted-documents duty, not just ticket access | gate AND-requires `hdk_can(..., 'restricted_docs')` | document id | helpdesk duty | tenant, campus | **VERIFIED_CONNECTED — newly completed** | `platform-document-gate.test.ts` | none |
| 4 | M25 ← M37 confidential evidence | Confidential evidence needs a compliance duty or ownership | gate AND-requires a cmp duty | document id | compliance duty | tenant, campus | **VERIFIED_CONNECTED — newly completed** | `platform-document-gate.test.ts` | none |
| 5 | M25 ← M33, M36, M37 document links | A module may link only a document the linker can already view | `private.doc_link_guard` trigger on `alu_documents`, `itm_documents`, `cmp_evidence_versions` | document id | `private.doc_decide(view)`; a refusal reads "document not found" so it cannot be used to probe | tenant | **VERIFIED_CONNECTED — newly completed** (two existing tests' fixtures were changed so the linker may view the document; see test results) | `platform-document-link-guard.test.ts` (3) | **Second pass:** M23 (text references) and M31 (id list) are now guarded too, by `private.doc_ref_guard` (row 33). M38 attach already checks ownership/office visibility and private categories. |
| 6 | M22 welfare ↔ M34 safeguarding | Safeguarding is owned by M34 alone; M22 must not be a path to it | `wel_vis`/`wel_any` need the M22 `safeguarding` designation, not principal/super admin; triggers refuse **new** safeguarding cases and referrals in M22 (22023); historical rows kept | none (M22 no longer holds new safeguarding content) | designation only | tenant, campus | **VERIFIED_CONNECTED — newly completed** (principal could read M22 safeguarding rows and escalate into them) | `medical-m22.test.ts` (41; the escalation and referral tests were rewritten to assert refusal) | Existing M22 safeguarding rows stay readable by designation holders; migrating them into M34 is a data decision, not done. |
| 7 | M34 events → M29 workflows, M30 webhooks, M18 | A safeguarding event must not leave the module | `private.sensitive_event_type` (safeguarding, medical, welfare, counselling, support); triggers on `int_subscriptions` and `wf_versions`; the M30 ingester skips them | event type and case id only (M34 never put names or text in events) | — | tenant | **VERIFIED_CONNECTED — newly completed** (M30 and M29 could subscribe to `safeguarding.*`) | `platform-sensitive-events.test.ts` (4) | M18 has no domain-event subscription of its own (checked); M26 reports do not reference `sg_*`/`sup_*` (grep). `helpdesk.*` events are not in the sensitive list: they carry only a ticket id. |
| 8 | M4 custody ↔ M35 extended-day pickup | A guardian M4 would stop at the gate must not collect from extended day | `private.ext_m4_pickup_block` called from `ext_checkout_v1`: `fam_access_reason(…,'pickup','pickup')` for the collecting guardian (directly or through an authorisation) plus a protective hold that names no guardian | guardian id | M4 | tenant, campus | **VERIFIED_CONNECTED — newly completed** (check-out used only `can_pickup` and M35's own rows) | `platform-m35-m4-pickup.test.ts` (5) | **Delegates who are not guardians cannot be checked against M4 by identity**, only against a protective hold on the child; M35's own restricted rows still apply. |

### P1 — operational integrations

| # | Source → Consumer | Purpose | Contract | Data crossing | Authorization | Tenant / campus scope | Status | Test evidence | Outstanding |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 9 | M23 facilities ↔ M38 helpdesk | A request and a ticket point at each other; statuses stay separate | `fac_requests.desk_ticket_id` is now checked against `hdk_tickets` (same school and campus; legacy `feedback_tickets` still accepted); one live request per ticket; cannot be changed or removed; `fac_request_desk_link_v1`, `fac_request_desk_create_v1` (idempotent key `fac-request:<id>`); M38 back-reference reports `matches` | ticket id, request title and category | requester or campus manager, and `hdk_t_get` visibility | tenant, campus | **VERIFIED_CONNECTED — newly completed** (M23 validated against the old complaints table) | `platform-facilities-helpdesk.test.ts` (6) | M23 request status and M38 ticket status are deliberately independent; no sync is offered. |
| 10 | M36 IT assets ↔ M38 helpdesk | A device fault can be raised on the helpdesk without leaking device data | `itm_tickets.desk_ticket_id` (new), guard trigger, `itm_ticket_desk_link_v1`, `itm_ticket_desk_create_v1` (key `itm-ticket:<id>`); M38 reports the M36 back-reference | ticket number, kind, priority. **No asset tag, serial, title, description, assignee or room** | `ticket_manage` duty (the reporter may view, not raise) | tenant, campus | **VERIFIED_CONNECTED — newly completed** (no contract existed) | `platform-it-assets-helpdesk.test.ts` (5) | — |
| 11 | M31 hostel ↔ M38 | `hst_requests.desk_ticket_id` | trigger now rejects an id that is not a live ticket of the school | ticket id | — | tenant | **IMPLEMENTED_NOT_INTEGRATION_TESTED** (guard added; covered only by the M31 suite staying green, no dedicated test) | `hostel-boarding-m31` suite | A link function and an M38 `hdk_ref` type for hostel requests do not exist. |
| 12 | M21 reception ↔ M38, M35 ↔ M38 | Helpdesk contracts | none | — | — | — | **MISSING_CONTRACT** (M38 `hdk_refs` accepts M15, M17, M23, M36, M37 only) | — | Add when a need is stated; not invented here. |
| 13 | M31 hostel ↔ M32 mess | Eligibility from hostel residence | `private.caf_hostel_resident` reads M31 allocations and leave at the moment of issue | student, hostel, date | M32 duties | tenant, campus | **IMPLEMENTED_NOT_INTEGRATION_TESTED** (both suites pass; not re-driven here) | `cafeteria-mess-m32`, `hostel-boarding-m31` | A joint journey test is outstanding. |
| 14 | M35 ↔ M24 clubs | A programme can sit on a club | `ext_programmes.club_id` FK to `school_clubs`; `ext_club_links` | club id | M35 duty | tenant | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `extended-day-m35.test.ts` | M24 membership is not synchronised with M35 enrolment. |
| 15 | M35 ↔ M11 billing and refunds (second pass: re-inspected, still no authoritative contract; not implemented) | Fees and refunds | `ext_billing_records.m11_invoice_id` (free uuid); refund maker-checker; **nothing sets `paid_confirmed` or `refund_completed`** | amounts, invoice id | M35 duty | tenant, campus | **CONTRACT_ONLY / MISSING_CONTRACT**: M11 exposes no invoice table, so `m11_invoice_id` is an unchecked reference and `invoiced` is asserted by the caller. No payment is faked. | `extended-day-m35.test.ts` | Needs an M11 receivable contract before M35 can claim `invoiced` or `paid_confirmed`. |
| 16 | M35 ↔ M18 notices | Guardian notices | `ext_notifications` outbox; `private.ext_notify_guardians` | generic text | — | tenant | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `extended-day-m35.test.ts` | Not routed through M18 consent and quiet-hours rules. |
| 17 | M35 ← M34 accommodations | Minimal operating instructions only | M35 reads approved, in-effect `sup_accommodations`; never needs, plans or `sg_cases` | instruction text | — | tenant, campus | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `extended-day-m35.test.ts` | Confirm the instruction text cannot name a diagnosis (an M34 authoring rule, not enforced by M35). |
| 18 | M37 ↔ M25 evidence | Evidence documents | covered by rows 4 and 5 | document id | — | — | **VERIFIED_CONNECTED — newly completed** | `platform-document-gate.test.ts`, `platform-document-link-guard.test.ts` | — |
| 19 | M37 ← M17, M23, M36 | Source references as evidence | `cmp_evidence_versions.source_module` limited to M17, M23, M36; M34 returns `m34_excluded` | reference only | cmp duty | tenant, campus | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `accreditation-compliance-m37.test.ts` | Source status is not re-read at assessment time. |
| 20 | M37 honesty | Never claim accreditation | every M37 read returns `basis: internal_self_assessed`, `accreditation_granted: false`, `regulator_certified: false` | — | — | — | **VERIFIED_CONNECTED** (reviewed in source and exercised in the M37 suite) | `accreditation-compliance-m37.test.ts` | — |
| 21 | M33 ↔ M27 login linkage | An alumnus signs in | `alu_profile_link_user_v1` requires an active tenant membership and refuses self-linking | user id | M33 duty | tenant | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `alumni-m33.test.ts` | Role assignment for linked alumni stays an M27 action. |
| 22 | M33 ↔ M24 RSVP | Reunions and events | M33 keeps its own event RSVP; no M24 contract | — | — | — | **MISSING_CONTRACT** | — | Decide whether M24 events or M33 events own reunion RSVP. |
| 23 | M33 ↔ M18 consent | Alumni communication consent | M33 `alu_consents` (append-only) and `comms_consent` column; M18 does not read them | — | — | — | **MISSING_CONTRACT** | `alumni-m33.test.ts` (M33 side only) | M18 must consult alumni consent before any alumni send. |
| 24 | M33 financial honesty | No payment, no tax receipt | no payment function exists; an acknowledgement carries a "not a receipt" disclaimer and needs a verified contribution; only `verified` counts as received | amounts in paise | finance team | tenant | **VERIFIED_CONNECTED** (source review and M33 tests) | `alumni-m33.test.ts` | — |

### P2 — documented gaps and earlier modules

| # | Source → Consumer | Status | Note |
| --- | --- | --- | --- |
| 25 | M19/M21/M22 ↔ M4 `fam_access_reason` | **VERIFIED_CONNECTED — newly completed** by merging M4 | M4 suite (`family-m04-*`) passes on the integration line; the M21 pickup test now asserts `guardian_verified`. |
| 25b | M4 contact-change outbox → M18 delivery | **VERIFIED_CONNECTED — second pass** (delivery to a recording test double; a real SMS or email provider is EXTERNALLY UNVERIFIED) | `fam_contact_outbox_pump_v1` hands M4 rows to `comms_outbox_enqueue_v1` (category `authentication` for the code, `critical` for notices to the old contact) and copies M18's outcome back (`queued` → `sent` or `failed`); the existing `comms-outbox` cron calls it before and after the send. Queueing never confirms a change: `verify_fam_contact_change` still needs the code, its hash and its 24-hour expiry. A request that ends withdraws a code still waiting in M18. Tests: `platform-m4-contact-delivery.test.ts` (9). |
| 33 | M25 ← M23, M31 document links | A facilities or hostel record may reference only a document its maker can view | `private.doc_ref_guard` (migration `…000330`) on `fac_compliance`, `fac_costs`, `fac_service_contracts`, `fac_documents` (`m25:doc:<id>` text) and `hst_applications.document_ids` (every id in the list) | document ref or id | `private.doc_decide(view)` for the maker; a refusal reads "document not found" | tenant | **VERIFIED_CONNECTED — second pass** | `platform-document-link-guard.test.ts` (4), `facilities-m23.test.ts`, `hostel-m31.test.ts` | The check uses the column naming who made the record; a later edit by a different user is checked against that original maker because these tables do not record the editor. |
| 34 | M18 attachment open → M25 short link | A restricted document opened through an attachment link must not get a long link | `docs_attachment_open_v1` returns `restricted`; the service signs a 60-second URL for it; access is rechecked (`doc_decide download`, including the parent gate) at every open | token digest | recipient identity | tenant | **VERIFIED_CONNECTED — second pass** | `platform-document-gate.test.ts` (12) | Certificate download (`/api/v1/certificates/[id]/download`) and `/api/media/read-url` sign their own links and are not M25 documents. |
| 26b | M3 student list and export × M27 permission × M28 campus scope (S13) | **VERIFIED_CONNECTED — S13 fix** (`sis_list_students_scoped_v1`, migration …000360; HTTP tests `platform-http-student-campus` and real PG17) | detail and guardian reads remain school-level (open) |
| 26c | M3 detail, guardian and enrolment reads, M4 guardian directory and listings × M27 × M28 (S13 follow-up) | **VERIFIED_CONNECTED — S13 follow-up** (migration …000370; HTTP tests `platform-http-student-reads`; real PG17) | other modules reading students directly; M4 mutations by link/custody/case id (see `S13_CAMPUS_SCOPED_READ_SECURITY.md`) |
| 26 | M4 concurrency (real PostgreSQL) | **NOT RUN** here | `family-m04-concurrency.pg.test.ts` needs a local server; the helper now reads `FAM_PG_URL`. |
| 27 | M10 report card → M25 | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | Not re-driven in this pass. |
| 28 | M14 adapters, M15 emergency events, M2/M3 status | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | Not inspected in depth; no change made. |
| 29 | M18 outbox ↔ domain events | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | `events_claim`/`events_mark` consumer exists; the cron route is in `DEPLOY_MILESWEB.md`. |
| 30 | M26 campus-scoped reports | **IMPLEMENTED_NOT_INTEGRATION_TESTED** | Grep: no reference to `sg_*`/`sup_*`/`hdk_*` internals. |
| 31 | M27/M28 authorization | **VERIFIED_CONNECTED** by the permission sweep | `platform-permission-sweep.test.ts` calls every read function of 16 sensitive module prefixes as six roles without a duty. **Limitation:** the sweep runs on the standard fixture (little sensitive data), so it proves "no unconditional exposure", not "no row leaks"; row-level checks live in the module suites and the new gate tests. |
| 32 | M29 adapters, M30 sync-handler registration | **BLOCKED_EXTERNAL_DEPENDENCY** for real providers; mocks only | M30 handlers are registered in tests via `registerSyncHandler`; nothing here claims a real provider. |

## Counts

Dependencies inspected: **35 rows** (some rows cover several module pairs).
Newly completed or fixed in this pass: **11** (rows 1–10 and 25; row 18 is covered by rows 4 and 5).
`VERIFIED_CONNECTED`: **18** (rows 1–10, 18, 20, 24, 25, 25b, 31, 33, 34). `IMPLEMENTED_NOT_INTEGRATION_TESTED`: **11** (rows 11, 13, 14, 16, 17, 19, 21, 27, 28, 29, 30). `CONTRACT_ONLY`: **1** (row 15).
`MISSING_CONTRACT`: **3** (rows 12, 22, 23). `BLOCKED_EXTERNAL_DEPENDENCY`: **1** (row 32). `SECURITY_REMEDIATION_REQUIRED`: **0**. Not run: **1** (row 26).


## Update: remaining student reads (`d905bbea`)

| Pair | Status | Note |
|---|---|---|
| Credentials (M21 cards) × M28 campus scope | integrated, HTTP-tested | issue, bulk, status, list, scan, scan log scoped; print loaders scoped but not tested across campuses |
| Gate pass list × M28 | integrated, HTTP-tested | writes were already scoped by M21 SQL |
| Chatbot × M4 guardian access | integrated, tested | wards from `fam_access_reason`; RAG audience and citations unverified |
| Library no-dues (M16) × M28 | integrated, probe-tested | was a P1 |
| Payments dues × M28 | integrated, HTTP-tested | office roles were school-wide |
| Print documents, certificates × M28 | integrated (fee receipt tested; certificates regression only) | lists/downloads unverified |

Open: `sis_children_for_user` ignores M4 link status; M4 mutations by id not campus-checked.

## Candidate 1.2: domain events without a handler (M18)

Method: event names taken from SQL `emit_domain_event` calls and module emit literals, compared with the handler registry
(`core/wiring.ts`). 128 found, 41 handled, **87 with no handler**. Names built from variables (`cafeteria.<kind>`,
`extended_day.*.<status>`, `hostel.allocation.accepted/declined`) are extra, and application-code emits may be missed.
An unhandled event is never claimed by the processor: it stays `pending`. Nothing marks it delivered.

Several modules notify inside their own SQL (`private.notify` into `in_app_notifications`) or use their own queue
(recruitment `rec_outbox`, `admission_comms_outbox`, `fam_contact_outbox`). So a missing handler does not by itself mean
nobody is told. This was **not** verified event by event.

| Class | Events | Decision in 1.2 |
|---|---|---|
| Security-sensitive: never fan out generically | `family.custody.*`, `family.case.*`, `family.insights.generated`, `examination.malpractice.opened`, `examination.incident.reported`, `hostel.incident.reported`, `consent.revoked`, `invite.*` | No handler |
| Needs email or SMS; no approved recipient contract | `recruitment.application.submitted`, `.candidate.hired`, `.interview.*`, `.offer.*`, `admission.offer.made`, `invite.created` | No handler. Own queues or manual follow-up; delivery not proven |
| Candidate for in-app, needs a recipient policy from the owner | `examination.marks.submitted` (verifier), `website.page.submitted` (approver), `hr.reimbursement.approved` (claimant), `hr.fnf.finalized` (staff member), `examination.invigilation.assigned` (invigilator), `transport.charge_schedule.published` (families), `integration.health.*` and `.delivery.dead` (school admin) | Proposed only |
| Already notified by the module in-app (spot-checked, confirm per event) | hostel leave, library, cafeteria, extended day, facilities, medical, receivables | No second handler, to avoid duplicates |
| Internal signal | `finance.*`, `campus.*`, `academic_session.*`, `payroll.approved`, `promotion.executed`, `student.enrolled`, `staff.created`, other exam workflow steps | None needed |

No handler was added: no repository document names an authorised recipient for any of these.

## Candidate 1.2: still-missing contracts

M35 billing to M11, M33 RSVP to M24, M33 consent to M18 (unchanged from 1.1).
