# DronaIQ — Platform Security Review (integration pass)

Scope: the boundaries between modules M1–M38 on the integration line. This is an engineering review of the repository and its tests on PGlite. It is **not** a penetration test,
nothing was run against a hosted database, and no external provider was contacted.

## Findings fixed in this pass

| ID | Severity | Finding | Fix | Migration | Test |
| --- | --- | --- | --- | --- | --- |
| S1 | Critical | **M25 decided document access from the document row alone.** A document linked to a safeguarding case (M34), a support record (M34), a restricted helpdesk attachment (M38) or confidential compliance evidence (M37) was visible to whoever M25's ordinary rules allowed (uploader, principal, admin staff, a share grantee), bypassing the module that owns the record. | `private.doc_parent_gate` is consulted by `private.doc_decide` for view, download, manage and share. M34 documents follow `sg_level`/`sup_doc_scope`; an uploader, principal, admin or share grantee gets nothing unless the parent record allows it. Denials return `found:false` and are logged. | `20261231000250` | `platform-document-gate.test.ts` |
| S2 | Critical | **M22 (medical and welfare) was a second path into safeguarding.** A principal could read M22 safeguarding rows and escalate a counselling case into one. | `wel_vis`/`wel_any` require the M22 `safeguarding` designation; triggers refuse new safeguarding cases and referrals in M22. Safeguarding belongs to M34 alone. | `20261231000260` | `medical-m22.test.ts` (rewritten assertions) |
| S3 | Critical | **M4 (custody, disputes, protective holds) was not in the line**, so M19/M21/M22/M35 ran in their no-custody-data fallback. | Merged M4 and M35 into the integration line (merge commits `9df0a2ea`, `dfa50856`). | (M4's own) | `family-m04-*`, `reception-m21.test.ts` |
| S4 | Critical (safety) | **M35 extended-day check-out ignored M4.** A guardian under a no-pickup custody order, with a disputed or suspended link, or a child under a protective hold, could be released. | `private.ext_m4_pickup_block` called from `ext_checkout_v1`; refusal is audited (`security.m4_*`) and returned as HTTP 403. | `20261231000290` | `platform-m35-m4-pickup.test.ts` |
| S5 | High | **Sensitive events could leave the module.** M30 webhooks and M29 workflow triggers could subscribe to `safeguarding.*`, sending the existence, timing and case id of a safeguarding matter to an external system or a workflow author. | `private.sensitive_event_type`; triggers on `int_subscriptions` and `wf_versions`; the M30 ingester skips such events even for older subscriptions. | `20261231000300` | `platform-sensitive-events.test.ts` |
| S6 | High | **Module document links trusted any document id.** M33, M36 and M37 checked only that the document existed, so someone who knew an id could attach (and then see the title of) a document they cannot open. | `private.doc_link_guard` trigger asks M25 whether the linker may view the document; a refusal reads "document not found". | `20261231000310` | `platform-document-link-guard.test.ts` |
| S7 | Medium | **Desk-ticket links were unchecked or checked against the wrong table.** M23 validated against the retired complaints table; M31 not at all; M36 had none. A made-up ticket id was accepted and shown as "forwarded". | Guard triggers (live M38 ticket of the same school and campus); link/create functions; one live request per ticket; link cannot be changed or removed. | `20261231000270`, `20261231000280` | `platform-facilities-helpdesk.test.ts`, `platform-it-assets-helpdesk.test.ts`, `hostel-m31.test.ts` |
| S8 | Medium | **Helpdesk tickets raised from IT faults could carry device data.** | The ticket text is the M36 ticket number, kind and priority only. No asset tag, serial, title, description, assignee or room. Tested by searching the created ticket for the seeded serial, tag, name and login. | `20261231000280` | `platform-it-assets-helpdesk.test.ts` |
| S9 | High | **A signed file link outlived the person's right.** M25 signs storage URLs for 5 to 15 minutes, so a link obtained just before a revocation, a closed break-glass or a removed team member kept working. | `docs_file_authorize_v1` now returns `restricted` for any document held by a parent-record gate (M34 case or support record, M38 restricted attachment, M37 confidential evidence); the service signs those links for **60 seconds**. Every download re-asks the database, so a revoked person cannot obtain another link. Ordinary documents keep 5 to 15 minutes. | `20261231000320` | `platform-document-gate.test.ts` |

## Controls checked and found sound (no change)

- M37 states `internal_self_assessed`, `accreditation_granted:false`, `regulator_certified:false` on every read; M34 is excluded from evidence by contract (`m34_excluded`).
- M33 has no payment function, states no tax exemption, labels an acknowledgement "not a payment receipt or a tax document", and only `verified` contributions count as received.
- M35 never sets `paid_confirmed` or `refund_completed` (nothing writes them); refunds need a second approver.
- M34 notifications and domain events carry a case id and generic text only. M38 refuses to link M22/M34 records to a ticket and screens private documents out of attachments.
- Append-only protections (audit and event tables) are present as triggers in M33, M34, M35, M36, M37, M38; the migration guard checks forced RLS and tenant keys on all 560 tenant-scoped tables.

## Cross-module permission regression

`tests/db/platform-permission-sweep.test.ts` discovers every `*_v1` read function (tenant, actor) in 16 sensitive module prefixes (`sg_ sup_ hdk_ cmp_ itm_ alu_ wel_ med_ ext_ hst_ msm_ fac_ facility_ int_ wf_ docs_`)
and calls it as a teacher, a parent, an accountant, an admin-staff user, a user with no membership and a principal of another school. Each must refuse or return nothing.
One deliberate exception: the accountant may read the M23 facilities budget report (aggregates, by design).

**Limits, stated plainly.** The sweep runs on the standard fixture, which holds little sensitive data, so it shows that no function exposes data unconditionally to those roles. It does not prove
that no row leaks across campuses; that is covered by the module suites and by the new gate tests. Roles not exercised by the sweep: super admin, campus admin, HR, IT admin,
helpdesk agent, safeguarding lead, compliance coordinator, external technician and alumnus appear only through the module-specific tests above, not in a single matrix.

## P0 follow-up: M34 x M25 x M22 (adversarial cases and what remains)

Tested on the database and service boundary (`platform-document-gate.test.ts`, 11 tests, and `platform-safeguarding-references.test.ts`, 2): unauthorised principal, ordinary teacher, student, uploader and admin; a share grantee; the reporter after submission; the person the concern is about (including a safeguarding lead who is named); a revoked investigator (refused on the very next request); a reviewer (read, never manage or share); break-glass (opens one case, read-only, no version history, closes at expiry, never opens another case, cannot be requested by the reporter); another campus's safeguarding lead; a guessed id answering exactly like a missing one; the signed link lifetime (60 s) and refusal after revocation, with the refusal logged. `document_access_log` records who, which document, allowed or denied and why, never contents.
**Structural check:** no function outside M34 references `sg_*`/`sup_*` tables except the reviewed contracts (the M25 gate; M35's approved-accommodation reader). M38, M37, M26, M18, M29, M19, M20 are therefore not reading M34 data; M34 notifications carry generic text with no interpolated name, body or reason.
**M22:** every M22 read path runs through `wel_vis`/`wel_any`, now designation-only for safeguarding; no route reads `wel_*` tables directly; new safeguarding cases and referrals are refused (22023) and the HTTP schema still lists the old value, which the database rejects. Historical rows are preserved. **No opaque cross-reference from M22 to an M34 case was built**: M22 holds no M34 reference and there is no legitimate flow that needs one today (adding one would itself be a link between the systems).
**Not covered:** HTTP route tests for these paths (the repository's route handlers are thin wrappers over the tested RPCs and no route-level test was added); the M18 share-open path in M25 (`openShared`) signs a normal-length link and was not shortened; search, CSV export and application-log behaviour were reviewed by reading and by the structural check above, not by black-box tests; M4's own `fam_cases` (kind `safeguarding_concern`) keeps a summary text of its own and is a separate system outside this review.

## Open items (not fixed here)

1. **M23 and M31 link documents by text reference or list**, so the document-link guard does not cover them (the matrix, row 5).
2. **M35 frontend (Neon) fails two of the repository's own guards**: 14 files under `app/admin/(console)/extended-day` and `app/portal/extended-day` use inline `style=` (the CSP has no `unsafe-inline` for styles), and the 12 new admin console pages do not call `requireAdmin("<path>")` the way `tests/unit/admin-core.test.ts` requires. Backend authorization is enforced in the database functions regardless, but the pages as written are not releasable. Frontend files were not edited, as instructed.
3. **M22 historical safeguarding rows** remain readable by `safeguarding` designation holders. Moving them to M34 is a data-migration decision.
4. **M35 delegates who are not guardians** cannot be checked against M4 by identity (M4 has no record of them); only M35's own restricted rows and a protective hold on the child apply.
5. **M35 billing** stores an unchecked `m11_invoice_id` because M11 has no invoice contract; no payment is claimed.
6. **Real-PostgreSQL concurrency tests** for M4 were not run in this pass (see test results).

## Frontend contract changes for Neon

None break existing calls. New RPCs (service-role only, same `p_tenant_id`/`p_actor_id` convention, `denied` ⇒ 403, `P0404` ⇒ 404, `P0409` ⇒ 409):
`fac_request_desk_link_v1(p_request_id, p_ticket_id)`, `fac_request_desk_create_v1(p_request_id, p_service_id?)`, `itm_ticket_desk_link_v1(p_ticket_id, p_desk_ticket_id)`, `itm_ticket_desk_create_v1(p_ticket_id, p_service_id?)`.
Behaviour changes a client may see: M25 `docs_get_v1`/`docs_file_authorize_v1` now return `found:false` for safeguarding, support-record, restricted-attachment and confidential-evidence documents the person has no right to;
M22 new safeguarding cases and referrals return 22023; M35 check-out may return `denied: m4_<reason>`; M30 and M29 reject sensitive event types with 22023; M21 pickup passes record `verified_basis: guardian_verified`.

## Second remediation pass

**S10. M23 and M31 document links were unguarded (fixed).** M23 stores `m25:doc:<id>` text on four tables and M31 stores a list of ids. A maker could link a document they could not open and so learn that it existed or read its title through the module that listed it. `private.doc_ref_guard` (migration `…000330`) now asks `doc_decide(view)` for the maker on every insert and on every change of the reference; a refusal reads "document not found". Residual: these tables do not record who edited a row, so an edit is checked against the original maker.

**S11. A restricted document opened through an M18 attachment link got a normal-length URL (fixed).** `docs_attachment_open_v1` now returns `restricted` and the service signs a 60-second link. The open already re-checked access every time (`doc_decide download`, including the parent gate), so ending a person's case access or the grant stops the next open (tested). Not changed: certificate download and `/api/media/read-url` sign their own links for non-M25 files.

**S12. Guardian contact-change codes were never delivered (fixed, delivery externally unverified).** See the matrix, row 25b. Security properties kept: the code is stored only as a hash in M4 and is removed from the M4 outbox row when handed over; M18 clears its copy once it has been sent, failed, suppressed or dead-lettered; queueing or "sent" never changes the guardian's contact (only the correct code before expiry does); a cancelled, expired, rejected or finished request withdraws a code still waiting; a guardian who stopped SMS gets no code by SMS and the reason is recorded. Residual: the code travels in `comms_outbox.payload` between queueing and sending (minutes, normally one cron tick); an SMS needs a registered DLT template at the provider, and neither a real SMS nor a real email provider was contacted.

**Still open.** M35 billing with M11 and M33 RSVP and consent with M24 and M18 were re-inspected and **not implemented**: M11 has no invoice contract (only fee collect requests, payments and allocations), nothing in the repository defines an M24 RSVP contract, and M18 does not read M33 consent. Building them would invent a contract; they stay `MISSING_CONTRACT` and no payment, receipt or message is claimed. M22 historical safeguarding rows and non-guardian pickup delegates are unchanged (items 3 and 4 above).


## Second-pass HTTP verification: findings

Evidence: 65 HTTP-level tests against populated multi-school, multi-campus fixtures, described in `DRONAIQ_INTEGRATION_TEST_RESULTS.md` (second-pass section), including exactly what was replaced.

**S13. Student list and student export were not campus-scoped (FIXED, verified over HTTP and on real PostgreSQL).** `GET /api/v1/exports/students` and `GET /api/v1/students` passed only the school id, so a principal limited to the main campus received the north campus's students (reproduced first on populated data: the file held A-13 to A-16). Fix (migration `20261231000360_platform_student_list_campus_scoped.sql`): `public.sis_list_students_scoped_v1(tenant, actor, filters, limit, offset)` resolves the boundary in SQL from the caller's own active membership through `private.campus_scope_state` (M27 role and status, M28 scope): school-wide sees every student including the unplaced; scoped sees only students whose current campus placement (`valid_to is null`) is one of their campuses; no membership, parent or student account, unmapped legacy label, strict scope without a campus, a null actor or another school all get `{total:0, items:[]}`, the same answer an empty school gives. A `campus_id` filter can only narrow. Total, search, filters, sort and paging share one predicate, so counts reveal nothing. Routes now call `listStudentsFor` (actor from the verified session, never from the request); the CSV code, formula defusing, column list (no medical notes, no APAAR id) and `bulk_import:run` meaning are unchanged. The unscoped `sis_list_students` remains only for the bulk-import duplicate check (it must see every admission number) and no route calls it; it is service-role only like every other RPC. A student whose placement ended is no longer visible to that campus's principal. Not changed: other core SIS reads (student detail, guardians list, enrolment lists) were not part of this fix and remain school-wide; see open items.
**S14. A wrong verification code is an HTTP 200 (behaviour note, not a defect).** `POST /family/guardians/contact-changes/[id]/verify` answers `200 {verified:false, reason:"mismatch", attempts_left}` for a wrong code. The change is not activated and the attempts are counted, but a client must read `verified`, not the status code. Neon should be told: success is `status:"activated"`.
**S15. M35 checkout of an already-released child is a replayed 201 (behaviour note).** `ext_checkout_v1` returns the existing attendance row with HTTP 201 when the child is already checked out, even with a different idempotency key and even when the second caller is a different or restricted guardian. No second release, event or time is written (tested under 6 concurrent attempts), but the response does not say "already released to someone else". It also does not reveal who. A UI must not read a 201 as "this guardian collected the child"; the pickup event is the record.
**S16. A `documents:admin` extra grant does not override `docs_report_v1` (sound, defence in depth).** The route gate opens, the SQL role check still refuses. Tested; no change.

**Controls confirmed over HTTP (no defect found):** M27 revocation, suspension, role change, grants and MFA policy take effect on the next request, cross-school access is refused with either school header, and a cross-site write is refused; M28 guessed ids from another campus or school answer like a nonexistent id, and writes to another campus change nothing; M35 cannot be bypassed by sending override fields, and custody refusals expose no order text; M38 confidentiality holds in success and denied bodies, internal notes never reach the requester, M22 and M34 records cannot be attached or referenced; exports defuse formulas and exclude medical and APAAR numbers; M18 status lookups never contain the message, the code or the address, and a contact change cannot complete without the correct, current, unused code from the right account.

**Limits of this evidence (do not read as "the platform is secure"):** the signed-in identity, the Supabase client, storage and the providers are replaced as listed; PGlite is not the hosted server; the cron routes, global search, preferences, quiet hours, emergency broadcast and the library and intake CSVs were not driven over HTTP; M35 billing, M11, M33, M24 contracts do not exist to test.


**S13 follow-up (student detail, guardian reads, enrolment reads, Module 4 family reads): FIXED for core SIS and Module 4; other modules still to audit.** Migration `20261231000370_platform_student_related_reads_campus_scoped.sql` extends the same database-derived boundary: `GET /students/[id]` (with its nested enrolments and guardians), `GET /guardians`, the Module 4 guardian directory, the 19 Module 4 read listings, and guards on the student-id and guardian-id routes of Module 4 and the student write routes. A campus-limited person gets a guardian only through a student at their campus, and child counts include only those students; out-of-scope records answer like missing ones. Parent and student self-service is unchanged. Full route table, tests, migration ordering and the list of read paths not yet scoped (other modules that read `students` directly, and Module 4 mutations by link, custody, case, pickup or dispatch id): `docs/S13_CAMPUS_SCOPED_READ_SECURITY.md`.


## Remaining student-data access (branch `fix/s13-remaining-student-read-scope`, commit `d905bbea`)

A repository-wide search for student-data paths after S13 found and fixed: credentials (ID/admit cards: issue, bulk, status, list, scan, scan log, print loaders), the Gate student-pass list, the chatbot's family context (it ignored revoked, suspended and disputed guardian links), library no-dues (P1, returned a north student's loan and fine counts to a main-campus principal), fee dues, printable documents, and certificate create/read-by-id; plus two existence oracles (competencies, alumni from-student). Nine other student-id routes were probed and found indistinguishable from "missing". Details: `DRONAIQ_REMAINING_STUDENT_DATA_ACCESS_INVENTORY.md` and `…_SECURITY_REPORT.md`.

Still open (not claimed safe): certificate lists and downloads, principal-level exams/homework (sections have no campus), chatbot RAG audience and citations, `sis_children_for_user` ignoring link status, M4 mutations by id, student-intake. Migration versions `…360` and `…370` collide with other remote branches; this branch uses `…400`. Platform-wide campus isolation is **not** claimed.

## Candidate 1.2: campus isolation dispositions

The API uses the service role, so each route or SQL function must apply the campus rule itself. Tests use two schools
and several campuses with synthetic records. "Guarded" means a campus-limited user is refused, or gets no rows, for a
student of another campus. **This is not a claim of complete multi-campus security**: see "Open" below.

| Area | School scope | Campus disposition | Evidence |
|---|---|---|---|
| Student list, profile, guardians, enrolments | tenant | Guarded | HTTP sweep of 23 per-student GETs; multicampus tests |
| Writes that take a student id in the body (family links, cases, consent, custody, event participation and awards, house points, library reservation, household) | tenant | Guarded (fixed in 1.2) | `platform-http-student-id-scope.test.ts` |
| Bulk student import | tenant | Guarded (fixed in 1.2): cannot update another campus's student | `platform-http-bulk-import-scope.test.ts` |
| Certificates: create, read, list, download, batch | tenant | Guarded | certificate tests |
| Attendance daily, chronic, mark; homework submissions and grading | tenant | Guarded for non-teachers; teachers follow section assignment | 1.2 tests |
| Exam marks and report-card reads, single-student actions | tenant | Guarded | `platform-http-exam-scope.test.ts` |
| Fee demands, adjustments, waivers, payments, assignments, statements, no-dues | tenant | Guarded | guard tests |
| Receivables accounts list | tenant | Rows filtered; **totals are school-wide** | `platform-http-transport-scope.test.ts` |
| Transport staff snapshot, assignments, boarding, applications, incidents, tracking, no-dues | tenant | Guarded | transport tests |
| Gate passes and visitor lists | tenant | Guarded | gate tests |
| Welfare and student support | tenant | Guarded | `platform-http-welfare-scope.test.ts` |
| Hostel | tenant | Guarded in SQL by hostel campus | hostel tests |
| Library loan lists, export and writes | tenant | Guarded by the loan's campus; issue does not check the borrower's campus | library tests |
| Reports (M26) | tenant | Campus-aware or refused. A user can re-read their own unexpired snapshot after a scope change | reports tests |
| Parent and student portals, chatbot, AI assistant tools | tenant | Own children or self only; assistant tools use the scoped lists | guardian-link tests, code review |
| Finance books, trust, HR | tenant | Not student-scoped on purpose; campus boundary for finance is undecided (M12 to M14) | n/a |

**Open, needing an owner decision (behaviour unchanged):**

- Whole-term school operations are not campus-limited: publishing report cards and schedules, result calculate, approve
  and publish, admit-card generation, registration populate and evaluate-all, locks, moderation by schedule, candidate
  allocation by section, OMR batch score and apply.
- **Known open read:** a campus-limited principal with `board_export_approve` can read a board export, whose rows carry
  no `student_id` and so cannot be filtered.
- Attendance lock and biometric reconcile; homework assignment maintenance on sections.
- Family writes addressed by link, custody, case or pickup id are not campus-checked in SQL. Activity check-in by
  participation id was not examined.
- Reconciliation, concessions, fee heads and structures, MIS and pulse aggregates are school-level.
- S13's open items: student-intake registry, welfare and bus-alert cron fan-out, alumni review existence check.
