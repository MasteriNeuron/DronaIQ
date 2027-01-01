# HANDOFF: current state of DronaIQ

Update this file at the end of every session that changes anything: what is live, what is open, what only the owner
can do. Keep history short (the last few changes); detail belongs in the PR. This file replaces one-off handover notes
such as `claude2.md`.

_Last updated: 1 Jan 2027 (marks maker-checker; branch `audit/senior-review`)._

## Branch `integration/dronaiq-backend-trial-candidate-1-1`: Candidate 1.1 (24 Dec 2026, NO PR, NOT merged, migrations NOT applied anywhere real)

Not a production approval. Fixed: S13 merged, M24 legacy approvals, campus guards on student-linked exam, result, fee and transport routes, office receipts to accounting, priority notices, private files signable by key. See the "Candidate 1.1" sections in `docs/DRONAIQ_BACKEND_TRIAL_CANDIDATE_1_REPORT.md`, the security review and the test results.

Owner to decide: accounting cutover date; retention and erasure policy (no school can be deleted today); `feat/authz-v2`. Blocked: M35 S15 commit `9b064836` is not on GitHub. Still unscoped by campus: see the table in the security review.

## Branch `integration/dronaiq-backend-trial-candidate-1`: backend integration TRIAL (24 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)

Not a release candidate. All ready module backends are merged; S13 is still open. Start with `docs/DRONAIQ_BACKEND_TRIAL_CANDIDATE_1_REPORT.md` (results, defects, next steps), then the inventory and migration reports beside it. Full suite: 5,024 passed, 3 failed (also on the integration baseline), 285 skipped; real-PostgreSQL suites 238 passed, 1 skipped.

Owner to decide: the approver backfill in `20261219000047`; applying `20261231000380` (guardian custody fix) to the integration branch; `feat/authz-v2`.

## Branch `feat/dronaiq-platform-assurance-claude-code`: platform assurance, first pass (24 Dec 2026, NO PR, NOT merged, nothing deployed)
- Verdict: not ready for release review. See `docs/DRONAIQ_GO_LIVE_READINESS_REPORT.md` (evidence, blockers, defects) and `docs/DRONAIQ_38_MODULE_FUNCTIONALITY_MATRIX.md`.
- Fixed: `/api/media/read-url` could re-sign Module 25 document keys (new migration `20261231000360` on the assurance branch, renumbered `20261231000390` on the trial branches because S13 took 360 and 370; apply before the code; not applied anywhere).
- Open: S13 (campus-aware student export), M35 screen guard failures, unmerged module branches.

## Branch `integration/dronaiq-platform-hardening-claude`: master cross-module integration and security hardening (24 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Built on M38 (`48448c6d`) with **M35 and M4 merged in** (neither was in the M29-M38 lineage; M4's `private.fam_access_reason` was missing, so M19/M21/M22/M35 ran without custody data). Integration and hardening only; no module was rebuilt.
- Migrations `20261231000250` to `20261231000310` (7): M25 parent-record gate (M34 case and support documents, M38 restricted attachments, M37 confidential evidence); M22 can no longer hold safeguarding; M23, M31 and M36 desk-ticket links checked against M38 with link and create-from-request functions; M35 check-out consults M4 (custody, dispute, suspension, protective hold); sensitive events cannot feed M30 webhooks or M29 workflow triggers; M33, M36 and M37 document links need M25 view rights. Recovery notes are in each file's header and in `docs/DRONAIQ_RELEASE_READINESS.md`.
- New tests: `tests/db/platform-*.test.ts` (document gate, facilities and IT helpdesk links, M35 pickup, sensitive events, document link guard, permission sweep). Existing tests changed because the behaviour they described is now stricter: `medical-m22` (escalation now refused), `reception-m21` (`guardian_verified`), `hostel-m31` (a made-up desk ticket is refused), `library-m16-remediation` and `family-m19-portals` (stand-ins set the real M4 function aside), `alumni-m33` and `it-assets-m36` (the linker owns the document).
- Reports: `docs/DRONAIQ_CROSS_MODULE_INTEGRATION_MATRIX.md`, `docs/DRONAIQ_PLATFORM_SECURITY_REVIEW.md`, `docs/DRONAIQ_INTEGRATION_TEST_RESULTS.md`, `docs/DRONAIQ_RELEASE_READINESS.md`. The platform is NOT declared fully integrated; the matrix lists what is connected and what is not.
- **Open for the owner or Neon:** M35 frontend uses inline `style=` and its admin pages lack `requireAdmin` (two repo guards fail); M34 and M38 frontends do not exist; M4 contact-change codes are queued but no worker delivers them; M35 billing has no M11 invoice contract; M33 RSVP and consent have no M24 or M18 contract; M23 and M31 document links are not covered by the M25 link guard; migration runner must apply M4's older versions out of order on any database that already ran M29+.
- **Second remediation pass (24 Dec 2026):** migrations `…000330` (M23 and M31 document links guarded by M25), `…000340` (an M18 attachment link to a restricted document gets the 60-second URL), `…000350` (M4 guardian contact-change codes and notices are handed to the M18 outbox by `fam_contact_outbox_pump_v1`, called by the existing `comms-outbox` cron; the M4 change still needs the correct code; delivery to a real provider is untested). New tests: HTTP-level M25 routes, M4 delivery through the M18 worker, real PostgreSQL clean build and M4 out-of-order upgrade, cron schedule check. All 25 real-PostgreSQL 17 suites pass (194 tests; run with `--no-file-parallelism`; commands in `docs/DRONAIQ_INTEGRATION_TEST_RESULTS.md`). Not built because no contract exists: M35 billing with M11, M33 RSVP and consent with M24 and M18. HTTP-level tests exist only for M25 documents; the other routes in the assignment are covered at the database or service level.

## Branch `feat/m38-campus-helpdesk-service-desk-claude`: Module 38 Campus Helpdesk & Service Desk (24 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M37 branch (`62bec888`). Backend only; Gemini Neon builds the screens (handover in section 12 of `docs/MODULE_38_FINAL_REPORT.md`, with every route, who gets through, schemas, states and limitations).
- Migration `20261230000240_campus_helpdesk_service_desk_m38.sql` (sorts after M37 and Neon's M35 file): 27 `hdk_*` tables (RLS forced, service role only; audit, events, messages, assignments, escalations, SLA events, article versions and ratings append-only; tickets state-machine guarded in the database), 74 public functions, 58 route files (72 handlers) under `/api/v1/helpdesk`, cron `/api/cron/helpdesk` (**every 15 minutes**, row added to `docs/DEPLOY_MILESWEB.md`).
- **Roles are M38 duties** (helpdesk admin, service manager, campus manager, queue manager, agent, specialist, auditor, document reviewer), given only by a principal or super admin; no principal, admin or teacher role gives access. Requester kind (staff, guardian, student) comes from school records; another guardian of the same child cannot see a ticket.
- Lifecycle of 12 states, rejected at the server and the database; stale `expected_version` is 409. SLA: policy snapshot per ticket (edits never rewrite running tickets), business-minute calendars (Asia/Kolkata, holidays), pause rules, at-risk and breached states, three escalation stages once per cycle, recorded results never rewritten, idempotent sweep.
- Internal notes never reach a requester. Attachments are M25 references (student, staff and medical documents refused; restricted files only for a document reviewer, reads logged). Approvals and knowledge-base publication are maker-checker. M22 and M34 records are refused outright; free text refuses secrets, safeguarding disclosures and medical detail.
- **Contracts**: M23 owns `desk_ticket_id` (back-reference reported as matches, not set or other ticket; linked status read-only, never resolves a ticket); `hdk_ticket_lookup_v1` and `hdk_refs_for_v1` are built but **M23 and M36 do not call them yet, and M36 has no `desk_ticket_id`**. M21 and M35 have no contract. M29 has no adapter (events carry `{id}` only). M26 not integrated. M30 has no inbound email, so **there is no email ingestion**. M18 is in-app only (queued is not delivered).
- Shared test edit: migration guard scoped count 494 to 521.
- Tests: PGlite 68, unit 10, real PG17 concurrency 8, guard 549, versions (96), tsc, ESLint, `next build` PASS; full suite 5 failures, all known baseline, none from M38.
- Needs the owner: apply the migration to staging, add the cron line, give the first two duties (admin and service manager) to different people, create categories, calendars, SLA policies, teams, queues and services, and ask M23 and M36 to adopt the lookup.

## Branch `feat/m37-accreditation-compliance-claude`: Module 37 Accreditation & Compliance (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M36 branch (`5eed2b2b`). Backend only; Gemini Neon builds the screens (handover in section 12 of `docs/MODULE_37_FINAL_REPORT.md`, with every route, who gets through, schemas and states).
- Migration `20261230000230_accreditation_compliance_m37.sql` (sorts after M36 and Neon's M35 file): 31 `cmp_*` tables (RLS forced, service role only; audit, reviews and histories append-only; published framework versions frozen), 152 functions, 80 route files with 95 handlers under `/api/v1/compliance/**`, cron `/api/cron/compliance` (`30 1 * * *`, row added to `docs/DEPLOY_MILESWEB.md`).
- **An internal self-assessment system only.** Every output says `internal_self_assessed`, `regulator_certified: false`. There is no regulator integration: submissions and external outcomes are recorded by a person and never verified by the system. An uploaded document is never auto-verified; a reviewer who is not the submitter decides each evidence version.
- **Roles are M37 duties** (compliance admin, accreditation coordinator, campus coordinator, evidence owner, reviewer, internal auditor, signatory, external assessor with expiry, trust admin), given only by a principal or super admin; no principal, admin or teacher access by default; no self-grant of powerful duties. Maker-checker throughout (publisher is not author or submitter; approver is not creator or completer; verifier is not owner; risk decider is not owner).
- Reuses M25 documents (student, staff and sensitive categories refused), M13, M28, M18 (in-app, queued is not delivered). M29 event-based only (no contract for approvals); M26 not integrated; M17, M23, M36 are reference and aggregate only; M34 excluded.
- Shared test edit: `tests/db/rpcAdapter.ts` `JSON_ARGS` gained `p_levels` and `p_scopes`; guard count 463 to 494.
- Tests: PGlite 42, unit 10, real PG17 concurrency 7, guard, versions (95), tsc, ESLint, `next build` PASS; full suite 6 failures, all the known baseline (identical on M36); no M37 test fails.
- Needs the owner: apply the migration to staging, add the cron line, give the first two compliance admin duties to people other than the principal (publication needs a different admin from the author), decide the school's evidence policy.

## Branch `feat/m36-it-assets-classroom-devices-claude`: Module 36 IT Assets & Classroom Devices (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M34 branch (`bd80a4c9`). Neon's M35 branch was not used. Backend only; Gemini Neon builds the screens (handover in section 12 of `docs/MODULE_36_FINAL_REPORT.md`, which lists every route, who gets through, and the screens and states to cover).
- Migration `20261229000220_it_assets_classroom_devices_m36.sql`: 23 `itm_*` tables (RLS forced, service role only; lifecycle, audit, relocations, inspections, readiness, ticket events and vendor reviews are append-only), 107 functions (74 public), 59 route files with 71 handlers under `/api/v1/it-assets/**`, one cron route `/api/cron/it-assets` (`15 1 * * *`, row added to `docs/DEPLOY_MILESWEB.md`).
- **Roles are M36 duties** (`it_admin`, `campus_it_admin`, `asset_manager`, `technician`, `classroom_coordinator`, `department_manager`, `finance_viewer`, `auditor`, `external_technician` with an expiry), given only by a principal or super admin; no role (principal, admin, teacher) gives device powers by itself, and nobody can grant themselves IT admin. Campus isolation uses the duty's campus and the person's M28 scope. Any staff member sees only their own assigned devices (no serial) and can report a fault.
- One active assignment per device (partial unique index plus the row lock); restricted (lost, stolen, compromised) devices cannot be assigned, transferred or returned to service until an administrator lifts it; retirement is requested and approved by different people, disposal by a third; a data wipe is `confirmed` only with a reference and a cleared person, and the system never performs or claims a wipe; a repair is verified by someone other than its technician; an audit is approved by someone other than its creator.
- **No secret is stored**: free text refuses password, code, token and key shapes; a licence keeps only the name of a secret-manager entry (`secret_ref`, never returned). The school still needs a secret manager. No student activity or browsing data exists. There is no public QR route.
- Posture has two sources never merged: manual (always "unverified") and provider (through the service-role ingest functions, for an M30 sync worker). **EXTERNALLY UNVERIFIED**: M30 has no MDM or endpoint connection kind, so the ingest path is tested with a mock only and no real feed has run.
- Gaps: M17 has no stock-issue or spare-part contract (stock-to-asset conversion not built); M29 has no IT-asset action contract (approvals are M36's own); M26 and M38 not integrated.
- Tests: PGlite 57, unit 10, real PG17 concurrency 12, guard 491 (463 scoped tables), tsc, ESLint, `next build` PASS; full suite: 6 failures, all baseline (the 5 known plus financial-intelligence-3b, which fails identically on M34 `bd80a4c9`); no M36 test fails.
- Not done by me, needs the owner: apply the migration to a staging database, add the cron line, choose the secret manager, give the first `it_admin` duty to someone other than the principal, and ask M30 for an endpoint connection kind before relying on provider-verified posture.

## Branch `feat/m35-extended-day-clubs-neon`: Module 35 Extended Day & Clubs (23 Dec 2026, full-stack, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M34 branch (`bd80a4c9`, which carries M26 to M34). Full-stack delivery (backend + frontend + tests + report in `docs/MODULE_35_FINAL_REPORT.md`).
- Migration `20261230000220_extended_day_clubs_m35.sql`: 13 `ext_*` tables (RLS forced, service role only; `ext_audit`, `ext_pickup_events`, and `ext_programme_versions` append-only), 52 `SECURITY DEFINER` functions (30 public `ext_*_v1` RPCs). Versioned before/after-school & club programmes, M24 `school_clubs` operational links, concurrency-safe enrolments & waitlists, sessions & supervision ratios, M8-isolated attendance, server-verified pickup authorisations & immutable handovers, M11 billing bridge with maker-checker refunds (`refund_approved` never locally marked `refund_completed`), M18 `queued` notices, read-only M34 safe operational accommodations (zero diagnosis/medical/safeguarding data), reports, and audit log.
- API `/api/v1/extended-day/**` (32 route files) with Zod validation and formula-injection-safe CSV exports; Admin Console `/admin/extended-day/**` (12 screens) and Family Portal `/portal/extended-day`.
- Tests: security migration guards at 453 tenant-scoped tables (481/481 PASS), PGlite DB integration (6/6 PASS), unit & safety suite (7/7 PASS), `tsc --noEmit` PASS, `eslint --max-warnings 0` PASS, 94 migration versions PASS, `git diff --check` PASS. Hosted DB, live browser visual QA, live M11 refund disbursement, and live M18 delivery are EXTERNALLY UNVERIFIED.

## Branch `feat/m34-special-education-safeguarding-claude`: Module 34 Special Education & Safeguarding (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M33 branch (`607ed8b9`, which carries M32 `57b7f5b8` and M26 to M33). Backend only; Gemini Neon builds the screens (handover in section 12 of `docs/MODULE_34_FINAL_REPORT.md`, which also holds the role matrix, lifecycles and limits).
- Migration `20261229000210_special_education_safeguarding_m34.sql`: 23 tables (`sp_*` shared, `sup_*` support, `sg_*` safeguarding; RLS forced, service role only; audit, progress, consent, case entries, decisions and acknowledgements append-only), 64 public functions. Support profiles, versioned plans, accommodations, referrals, consent, consented guardian view, documents; confidential concern intake and case management, break-glass, aggregates, audit, daily sweep.
- **No diagnosis exists anywhere** (no column, no field; needs are school-configured categories). **No access comes from a school role:** principals, admins and teachers see nothing by role. Access comes from a duty the school gives (`/student-support/duties`, principal only, never to oneself for safeguarding) plus being on a student's team or holding the case. The person a concern is about is excluded everywhere; the reporter gets only a receipt.
- Separation of duties in the database: plan and accommodation approvers are not their authors; referral deciders are not their referrers; break-glass reviewers are not requesters. Urgent or high-risk cases close only by a lead with a reason code and note. Break-glass is one case, read-only, at most 4 hours, justified and reviewed.
- Guardian consent is purpose-specific, attributable, revocable and append-only; a guardian relationship is never treated as consent. Notices and events carry no content (generic text; event payload is `{case_id}`).
- API `/api/v1/student-support/**` and `/api/v1/safeguarding/**` (52 route files, 64 handlers) behind `["notifications:read","portal:read"]` as the door; the database decides. Cron `/api/cron/student-support` daily (row added to `docs/DEPLOY_MILESWEB.md`).
- Tests: PGlite 55, unit 10, real PG17 10 (found and fixed a concurrent idempotency race), guards at 440 tables (468 tests), tsc, ESLint, 93 migration versions, `next build` PASS; full suite shows only the base's 5 known failures. The hosted database, browsers, real email/SMS, the M27 role assignment and the M25 file download path are EXTERNALLY UNVERIFIED.
- Gaps (documented, not worked around): no M29 safeguarding adapter, no safe M22 interface (one opaque pointer only), no M5/M9/M10 accommodation contract, no teacher-of-student contract (explicit team rows instead), no M37 retention contract, no student-participation write path.
- Open: add the cron row on the host; give duties and create categories and risk levels (rank 70+ means high priority); **M25's download must honour M34 links**; stop using M22's `wel_cases` safeguarding route; a policy-driven emergency access model is an M27 enhancement. Next module: to be assigned.

## Branch `feat/m33-alumni-advancement-claude`: Module 33 Alumni & Advancement (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M32 branch (`57b7f5b8`, which carries M31 `639eb8ab` and M26 to M31). Backend only; Gemini Neon builds the screens (handover in section 11 of `docs/MODULE_33_FINAL_REPORT.md`, which also holds the full contract, roles, lifecycles and limits).
- Migration `20261228000200_alumni_advancement_m33.sql`: extends `alumni_profiles` (campus, programme, batch, membership status, per-field privacy, merge/archive state, version, unique per student) and adds 19 `alu_*` tables (RLS forced, service role only, audit log and consent history append-only), 81 public `alu_*_v1` functions. Profiles from M3 alumni students, duplicates and merge, self-service, directory consent, groups, mentoring, volunteering, reunions with RSVP and waitlist, campaigns, donors, pledges, contributions, documents, announcements, reports, exports, audit.
- **No money moves and none is claimed.** A pledge is a commitment; a contribution is `reported` until a *different* finance person confirms it (`verified`); only `verified` counts as received. Nothing posts to M12, no tax or receipt claim, no card/CVV/UPI/bank data stored. M11, M12 and M30 have no donation contract; M24's registration is student-only (alumni RSVPs live in `alu_events`/`alu_rsvps` with a soft `m24_event_id`); M29 has no alumni adapter (approvals are in M33). All documented as missing.
- Separation of duties enforced in the database: campaign approver is not its creator, contribution verifier is not its recorder or the donor, profile verifier is not its creator or the person themselves. Mentoring needs both sides' consent; contact only if both share. Directory consent is per field and starts off.
- API `/api/v1/alumni/**` (64 new route files, 80 handlers; the legacy `GET /alumni`, `PATCH /alumni/[id]`, `POST /alumni/[id]/review` are untouched), all behind `["notifications:read","portal:read"]` as the door; the database decides. Cron `/api/cron/alumni` daily (row added to `docs/DEPLOY_MILESWEB.md`). The public site feed now honours the per-field choices.
- Tests: PGlite 58, unit 11, real PG17 7, guards at 417 tables (476 security tests), tsc, ESLint, 92 migration versions, `next build` PASS; full suite shows only the base's 5 known failures. Found and fixed during the build: a null-propagation bypass in the group-moderator check and a first-pledge donor race. The hosted database, browsers, real email/SMS, real payments and the M27 alumni login/role assignment are EXTERNALLY UNVERIFIED.
- Open: before applying to a hosted database, check for duplicate `student_id` in `alumni_profiles` (the new unique index fails otherwise); add the cron row on the host; create alumni logins and the alumni role in M27, then link them with `POST /alumni/profiles/[id]/link-user`; a donation contract in M11/M12/M30 would let `verified` come from the payment owner. Next module: to be assigned.

## Branch `feat/m32-cafeteria-mess-pos-claude`: Module 32 Cafeteria / Mess & POS (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M31 branch (`639eb8ab`, which carries M26 to M31). Backend only; Gemini Neon builds the screens (not yet assigned). Full contract, roles, lifecycle rules, report list and limits: `docs/MODULE_32_FINAL_REPORT.md`.
- Migration `20261227000190_cafeteria_mess_pos_m32.sql`: 24 `caf_*` tables (RLS forced, service role only, audit log and item price history append-only), 71 public `caf_*_v1` functions. Facilities, counters, windows, closures, staff; items, variants, price history, menus, recipes; production with M17 stock moves, waste; plans, enrolments, live meal eligibility with M31; POS shifts, orders, tax breakdown, discounts, void, refund request/approve/complete, reconciliation; reports, announcements, documents.
- Reuses, does not replace: M4 `family_ok`, M11 `fee_issue_invoice`, M17 `inventory_record_movement_at` (the only stock writer), M18 notify and events, M25 documents, M27 roles, M28 campus scope, M31 boarders (read live, same conditions as `hst_mess_roster_v1`; `hostel_unavailable` if M31 fails).
- **No payment is taken.** Methods are cash, a typed UPI reference (stored unverified) and a student charge (receivable, finance links an M11 invoice with `caf_charge_settle_v1`). M11 has no POS payment contract, M12 has no cafeteria source type (nothing posted), M17 has no food category, M22 has no safe dietary contract (nothing read). All documented as missing, not worked around.
- API `/api/v1/cafeteria/**` (63 route files, 70 handlers), all behind `["notifications:read","portal:read"]` as the door; the database decides by role, facility assignment, campus and family link. Cron `/api/cron/cafeteria` daily (row added to `docs/DEPLOY_MILESWEB.md`). A `403` with `discount_over_limit`, `self_approval` or similar means an approver or another person must act; a `409` `not_eligible:<reason>` is a meal refusal.
- Tests: PGlite 33, unit 10, real PG17 6, guards at 398 tables (457 security tests), tsc, ESLint, 91 migration versions, `next build` PASS; full suite shows only the base's 5 known failures. The hosted database, browsers, real payments and real message delivery are EXTERNALLY UNVERIFIED.
- Open: the hosted database needs the migration and the cron row; cafeteria has no plugin key of its own (gated by `core.rbac` and the database, a product decision); no payment gateway; no ledger posting. Next module: to be assigned.

## Branch `feat/m31-hostel-boarding-claude`: Module 31 Hostel & Boarding (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M30 branch (`884ce24c`, which carries M26 to M30). Backend only; Gemini Neon builds the screens. Full contract, roles, lifecycle rules and limits: `docs/MODULE_31_FINAL_REPORT.md`.
- Migration `20261227000180_hostel_boarding_m31.sql`: 17 `hst_*` tables (RLS forced, service role only, audit log append-only), 63 public `hst_*_v1` functions. Hostel, building, room type, room, bed; applications, waitlist, offers, check-in, transfer (maker-checker), check-out, renewal; leave and pass with guardian consent and overdue/missing tracking; roll-call; restricted incidents; visitors; complaints; notices; dashboards and reports. No double-booked bed (partial unique indexes plus row locks).
- Reuses, does not replace: M4 `family_ok` for every family check, M5 sessions, M11 `fee_issue_invoice` for the hostel charge (no ledger here), M18 notify and events, M22 (soft links only, no medical data), M23 and M21 links, M25 documents and No-Dues, M27 roles, M28 campus. M30 is not used (no external provider).
- API `/api/v1/hostel/**` (50 route files, 61 handlers), all behind `["notifications:read","portal:read"]` as the door; the database decides by role, hostel duty, campus and family link. Cron `/api/cron/hostel` every 10 minutes (row added to `docs/DEPLOY_MILESWEB.md`).
- Frontend contract: a `403` carrying `self_decision` means another person must decide; incident detail is audited as read; visitor phones are masked; family view is `GET /students/{id}/overview`; roster for M32 is `GET /hostels/{id}/mess-roster`. Capabilities per role are in section 4 of the report; `GET /hostels` returns `my_access` per hostel so the UI can show only what the person may do.
- M25 hostel clearance is now real (`createHostelClearanceAdapter`); a student who never boarded is `not_applicable`.
- Tests: PGlite 33, unit 10, real PG17 9 (three runs), guards at 374 tables (433 security tests), tsc, ESLint, 90 migration versions, `next build` PASS; full suite shows only the base's 5 known failures. The hosted database, browsers and real message delivery are EXTERNALLY UNVERIFIED.
- Open: the hosted database needs the migration and the cron row; hostel has no plugin key of its own; waitlist promotion is manual; `desk_ticket_id` is an unchecked soft link. Next module: M32 Cafeteria / Mess & POS (done, see below).

## Branch `feat/m30-integrations-claude`: Module 30 Integrations and External Services (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M29 branch (`1678ea70`, which carries M26 to M29). Backend only; Gemini Neon builds the screens. Full contract, rules, provider catalogue and limits: `docs/MODULE_30_FINAL_REPORT.md`.
- Migration `20261226000170_integrations_m30.sql`: 13 `int_*` tables (RLS forced, service role only, audit log append-only), 44 public `int_*_v1` functions. Provider connections per school or campus, sandbox and production kept separate (production activation needs a second administrator), credentials encrypted on the server (`INTEGRATION_CREDENTIAL_KEY`, never returned), rotation and revocation, per-minute rate and daily quota, health and incidents, inbound webhooks (signature plus replay protection), outbound subscriptions with signed deliveries, retry, back-off and dead letters, versioned mappings, sync job scheduling, usage report, audit history.
- Reuses, does not replace: M18 (owns delivery; its providers stay in `comms_channel_configs`), M29 (M30 only emits `integration.*` events), M11 (verifiers reused), M25 (implements its `SignatureProvider`), M27 roles, M28 campus scope. `/api/v1/integrations/**` (29 route files), public receiver `/api/integrations/hooks/[endpointId]`, `/api/cron/integrations` (every minute, row in `docs/DEPLOY_MILESWEB.md`).
- M1 (malware, domain, TLS) and M14 (background verification) have **no real vendor**: documented contracts plus mocks only.
- Tests: PGlite 23 + service 24, unit 17, real PG17 8 (three runs), guards at 357 tables, tsc, ESLint, 89 migration versions, `next build` PASS; full suite shows only the base's 5 known failures. All provider traffic was mocked: real providers and the hosted database are EXTERNALLY UNVERIFIED.
- Open: the hosted database needs the migration, `INTEGRATION_CREDENTIAL_KEY` and the cron row; a vendor for M1 and M14; owner modules register sync handlers; accountant payment-connection view needs a finance-facing route. Next module: to be assigned.

## Branch `feat/m29-workflow-governance-claude`: Module 29 Workflow Automation and Governance (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M27 branch (`eb5e72c8`, which carries M26, M27, M28, M23). Backend only; Gemini Neon builds the screens. Full contract, rules, action catalogue and limits: `docs/MODULE_29_FINAL_REPORT.md`.
- Migration `20261225000160_workflow_governance_m29.sql`: 14 `wf_*` tables (RLS forced, service role only, event log append-only, published versions and decisions immutable), 80 functions (39 public `wf_*_v1`, engine entry points `wf_ingest_v1`, `wf_work_v1`, `wf_tick_v1`).
- A definition is data run by one fixed SQL interpreter (events, record status, schedules, manual; conditions, sequential and parallel steps, approvals with chains, tasks, waits, reusable components). Actions are an allowlist; M18 notify and outbox, M23 facility decisions (proven end to end), and M4, M17, M21 decision adapters (built, not exercised against seeded records).
- Reuses `domain_events` (read only with its own cursor), M18, M27 roles and M28 campus scope. No second engine, queue or permission system. `/api/v1/workflow/**` (29 route files), `/api/cron/workflow` (every minute, row added to `docs/DEPLOY_MILESWEB.md`).
- Maker-checker and change approval are in the database; a refused decision comes back as `{denied}` and the service turns it into HTTP 403.
- Tests: PGlite 34, real PG17 8 (three runs), unit 7, guards at 344 tables, tsc, ESLint, 88 migration versions, `next build` PASS; full suite shows only the base's known failures. Hosted database and real providers: not touched.
- Open: the hosted database needs the migration and the cron row; domain-record adapters for the other modules are added module by module. Next module: M30 Integrations and External Services.

## Branch `feat/m27-identity-access-claude`: Module 27 Identity and Access Management (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M26 branch (`b8b72062`). Backend only; Gemini Neon builds the screens. Full contract, rules and limits: `docs/MODULE_27_FINAL_REPORT.md`.
- Migration `20261224000150_identity_access_m27.sql`: 9 `iam_*` tables (RLS forced, service role only, event log append-only), 31 `iam_*_v1` functions, replaced `accept_tenant_invitation` and the RLS helpers `is_tenant_member` / `member_role_in` (they now honour active extra roles). API `/api/v1/iam/*`, cron `/api/cron/iam`, `requireTenantPermission` now also honours extra roles and live grants (only when the base role denies) and enforces the school's MFA policy.
- Reuses Supabase Auth, `tenant_memberships`, the RBAC catalogue and M28 campus scope; no new permission was added, no auth system replaced. `origin/feat/authz-v2` (PR #47) is unmerged and overlaps M28; M27 uses the `iam_` prefix so a later reconciliation is possible. Owner decision.
- Limits: sessions cannot be listed or ended (only refused per request); extra roles are not honoured by older definer functions that check the base role inline; notifications are in-app only.
- Tests: PGlite 35, real PG17 7 (three runs), unit 9, guards (330 scoped tables), tsc, ESLint, migration check, `next build` PASS. Full suite: 5 failures, all on the untouched base too. Hosted database and real MFA enrolment are EXTERNALLY UNVERIFIED.

## Branch `feat/m26-analytics-reporting-claude`: Module 26 Analytics and Reporting (23 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M23 branch (`ffff4db6`), so it has M21, M22, M23 and M28 but not M24. Backend only; the screens are built separately. Migration `20261223000140_analytics_reporting_m26.sql` adds 5 `rpt_*` tables (RLS forced, service role only), 17 `report_*_v1` functions and 34 `private.rpt_*` helpers. API `/api/v1/reports/*` (catalog, dashboard, run, export, saved, schedules, subscriptions, runs, audit; permission `mis:read`, plugin `core.mis_reports`) and `GET /api/cron/reports` (hourly; cron line added to `docs/DEPLOY_MILESWEB.md`).
- Reuses, does not replace: `mis_financial_summary`, `mis_admissions_funnel`, M28 `school_rollup` / `campus_comparison_v1` / trust `min_cell_size`, `ops_summary_data`, `attendance_chronic_absentees`, M24 `activities_event_analytics_v1` (only if M24 is installed). The old `/api/v1/mis/*` routes are untouched.
- Every report is an aggregate; no student or employee is returned. Rows under the minimum group size (trust `min_cell_size`, default 10, never below 5) are withheld, plus the next smallest rows so they cannot be worked out by subtraction. Role and campus scope are checked in the database. Exports are built only from a result the database has already made safe. Differencing across different filters cannot be fully prevented (stated in the report).
- Tests: PGlite 31, unit 10 (CSV and hand-written Excel package read back), real PG17 7 (replay, 3,000-student school, races on cache, exports, due schedules; also with M24 installed), security 321 scoped tables, tsc, ESLint, migration check (86 versions), `next build` PASS. Full suite: 6 failures, identical on the untouched base `ffff4db6` (`financial-intelligence-3b` large refund, complaint SLA, `hero-studio`, `site-nonce-navigation`, 2 in `site-phone-header`). Scheduled reports are in-app only (no email, SMS or WhatsApp). The Excel file was not opened in Excel. Report and API contract for the screen builders: `docs/MODULE_26_FINAL_REPORT.md`.
- Left unfinished: the M4 contact-change screens (`feat/m04-contact-change-frontend-claude`, not pushed). Next module: M27 Identity and Permissions.

## Branch `feat/m23-facilities-maintenance-claude`: Module 23 Facilities and Maintenance (22 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M22 branch (`6453f64d`). Backend only; the screens are built separately. Migration `20261222000120_facilities_maintenance_m23.sql` adds 20 `fac_*` tables (RLS forced, no client grants, service role only, `fac_events` append-only), 60 `facility_*_v1` functions and `private.fac_*` helpers. API `/api/v1/facilities/*` (53 routes, `campus_life:read`, plugin `core.campus_life`; the database decides who may do what and answers 404 for anything outside the school or campus).
- Reuses M17 (assets, stock issue through `inventory_record_movement_at`, vendors, `asset_maintenance_logs`), M12 (`post_journal_entry`, key `m23:cost:<id>`), M25 documents, M28 campus scope, M22 medical notices, M38 desk tickets. Facility roles (manager, technician, inspector) are in `fac_staff`, granted by a principal; contractors are M17 vendors mapped to logins in `fac_vendor_users` and see only work assigned to their vendor.
- Approvals: safety-critical, vendor or over-limit (default ₹10,000) work needs a principal other than its creator; costs over the limit or budget need a principal; emergencies start approved and need a principal's review before closing.
- Tests: PGlite 36 (eight workflows, lockdown), service 6, real PG17 replay and 9 races 10, security 411 (316 scoped tables), tsc, ESLint, migration check (85 versions), `next build` PASS. Full suite: 7 failures outside M23 (the 6 baseline plus `financial-intelligence-3b` "large refund", date-dependent, also fails on the M22 branch). Notices in-app only; the daily job `POST /api/v1/facilities/maintenance` needs a scheduler. Report with permissions, API and contracts: `docs/MODULE_23_FINAL_REPORT.md`.
- Left unfinished: the M4 contact-change screens (`feat/m04-contact-change-frontend-claude`, not pushed). Next module: M24 Events and Activities, already implemented on `feat/m24-events-activities-copilot` (`089935bd`, report `docs/MODULE_24_EVENTS_ACTIVITIES_FINAL_REPORT.md` on that branch): reuse it, do not rebuild.

## Branch `feat/m22-medical-welfare-claude`: Module 22 Medical and Student Welfare (22 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M21 branch (`004c8415`). Backend only; the screens are built separately. Migration `20261222000110_medical_welfare_m22.sql` adds 26 `med_*` / `wel_*` tables (RLS forced, no client grants, service role only), 63 `*_v1` functions and `private.med_*` / `wel_*` helpers. API `/api/v1/medical/*` (48 routes, `campus_life:read`, plugin `core.campus_life`; the database decides who may do what). Medical data is separate from the student profile and from the generic student APIs.
- Roles come from `med_designations` (medical, counsellor, safeguarding), granted by a principal. Teachers get only an alert card for students they teach. Parents see a summary only with a verified M4 link and health grant. Counselling notes: counsellor only. Safeguarding: safeguarding officer or principal. Emergency access: any staff on the campus, with a reason, 30 minutes, 5 an hour, immutable, guardians and clinic told. History tables are append-only.
- Tests: PGlite 41, service 6, real PG17 replay and 9 races, real PG17 with the real M4 migrations 4 (needs `M04_MIGRATIONS_DIR`), security (296 scoped tables), tsc, ESLint, migration check, `next build` PASS; full suite has the 6 baseline failures only. Notices are in-app only (no SMS, WhatsApp or push). Old `student_health_profiles` / `infirmary_visits` are untouched. Report: `docs/MODULE_22_FINAL_REPORT.md` (has the permission table for the screen builders).
- Left unfinished: the M4 contact-change screens (`feat/m04-contact-change-frontend-claude`, not pushed). Next module: M23 Facilities and Maintenance.

## Branch `feat/m21-reception-visitors-claude`: Module 21 Reception and Visitor Management (22 Dec 2026, pushed, NO PR, NOT merged, migration NOT applied anywhere real)
- Built on the M20 frontend branch (`687a0552`). Migration `20261222000100_reception_visitors_m21.sql` extends `gate_visitors` and `student_gate_passes` and adds `reception_blocklist`, `reception_pickup_handovers`, `reception_visit_documents`, 29 `reception_*_v1` functions and guard triggers. API `/api/v1/reception/*`; screens `/portal/reception/*`; printable badge `/portal/print/visitor-pass/[id]`. The old `/api/v1/gate/*` visitor and pass writes now call the same service.
- Pickup is released only to a server-verified guardian or authorization, with a server-side OTP and a handover record; a database trigger blocks any other route. Out-of-scope campus or school objects answer 404.
- Tests: PGlite 49, real PG17 concurrency and migration replay 7, UI 54, service 6, security 378, tsc, ESLint, migration check, `next build` PASS; full suite has the 6 baseline failures only. Browser click-through NOT RUN. Real M4 verdict path NOT RUN. Report: `docs/MODULE_21_FINAL_REPORT.md`.
- Open: no SMS/WhatsApp/phone push (in-app only); merge must reconcile `tests/security/migrations-guard.test.ts` (270 scoped tables here); I changed the demo seed passes and the ops-intelligence fixture because the new pickup and one-open-visit-per-phone rules reject their old rows.

## Branches `feat/m20-teacher-portal-claude` (backend) and `feat/m20-teacher-portal-frontend-claude` (screens): Module 20 Teacher Portal (22 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Built on the Module 19 branch. Migration `20261222000090_teacher_portal_m20.sql`: one teacher rule (class, subject, campus), teacher reads, `lesson_plans` workflow. Homework creation and marks entry now check the subject, and marks entry checks the campus; `GET /api/v1/students/[id]` for teachers now also checks the campus (403 instead of 404).
- API `/api/v1/teacher/*`; screens `/portal/teacher/{classes,attendance,timetable,homework,marks,lesson-plans,leave}` and `/portal/principal/lesson-plans`. Frontend is on its own branch and worktree; Gemini Neon could not be reached, so nothing was coordinated.
- Tests: PGlite 22, real PG17 4, services 12, UI 35, tsc, migration check, `next build` PASS; full suite 6 baseline failures only; browser click-through NOT RUN. Report: `docs/MODULE_20_TEACHER_PORTAL_REPORT.md`.
- Open: merge with M4/M28 must reconcile `tests/security/migrations-guard.test.ts` counts (267 scoped tables here); the existing `student-details` page has a lint error that predates M20.

## Branch `feat/m19-parent-student-portals-claude`: Module 19 Parent and Student Portals (22 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Built on `feat/m16-library-complete-claude` (`a8a83fe9`). Migration `20261222000080_family_portals_m19.sql`: one database rule `private.family_access` (student self; parent needs membership plus guardian link; M4 verdict decides per category when installed, fails closed), family RPCs, and the `student_leave_requests` leave workflow.
- Existing parent reads (attendance, dashboard, transport, homework, results, report cards, fees, classroom links, complaints) now follow the rule. New API `/api/v1/family/*`; screens `/portal/{parent,student}/[section]`, staff review `/portal/{principal,teacher}/student-leave`.
- Tests: PGlite 21, real PG17 + real M4 4, UI/service 48, security 343, tsc, ESLint, migration check, `next build` PASS. Full suite: 6 baseline failures only. Browser click-through NOT RUN (no Auth stack). Report: `docs/MODULE_19_PARENT_STUDENT_PORTALS_REPORT.md`.
- Open: M4 and M28 must be merged for custody and campus rules to apply in production; merge must reconcile `tests/security/migrations-guard.test.ts` counts (266 scoped tables here); live delivery of leave notices EXTERNALLY UNVERIFIED.

## Branch `feat/m16-library-complete-claude`: Module 16 Library, completed (22 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Built on `fix/m16-final-remediation-claude` (`3613386`) plus `integration/m17-m28-campus-claude` (`ce2953d`). New migration `20261219028910` (campus, partial deliveries, M25 links, `library_me_v1`, digital access follows the campus rule).
- Screens: `/portal/principal/library/*` (overview, catalogue, issue and return, reservations, members, fines, acquisitions, digital, reports, audit) and `/portal/library` for students, parents and teachers. API under `app/api/v1/library/`.
- Tests: 7 end-to-end workflows (PGlite, 35), real PG17 concurrency/lock-order/campus (23), real M4 contract (4), UI contract and render (74), tsc, ESLint, `next build` all PASS. Full suite has 6 baseline failures that also fail on the base. Browser click-through NOT RUN. Report: `docs/MODULE_16_FINAL_REMEDIATION_REPORT.md`.
- Open: M11 fee worker and live storage signing are EXTERNALLY UNVERIFIED; M4 `library` category; merge order with M28 must reconcile `tests/security/migrations-guard.test.ts` (counts changed here: 265 scoped tables, `library_document_links`).

## Branch `integration/m17-m28-campus-claude`: M17 x M28 campus scope, with M25 and M18 merged in (21 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Contains: M17, M25 (`9d85efe`), M18 (`cf26665`) and the parts of M28 that M17 needs (three migrations, helpers, DB tests). The four source branches are unchanged. M28's RBAC, routes and manifest are NOT carried: merging M28 itself is a separate decision.
- Done: server-side campus gate on every M17 list, detail, export, dashboard and action; database guards (migrations `20261219028901`, `028902`); create/approve workflows for scoped users fixed (campus passed and validated); campus picker on the new indent, order and store forms; history keeps its campus; stock audits and the item catalogue stay school-level.
- M25: M17 document links hold only `m25:doc:<uuid>`, resolved by M25 with the viewer's permissions; keys and URLs never reach the browser. M18: the real handler consumes all nine template keys; campus requests notify only managers allowed at that campus.
- Tests: combined PGlite test (16), real PostgreSQL 17 campus concurrency (7) and the other real-PG suites, 85-migration replay with M4/M11/M12/M16 on PG17, tsc, ESLint, `next build`. Remaining full-suite failures (6) are baseline and unrelated. Report: `docs/MODULE_17_M28_CAMPUS_INTEGRATION.md`.
- Open: ops intelligence is school-level; scoped lists scan at most 5,000 rows; old opaque document refs are label-only; live S3, real email provider and any real database are unverified; merge order with M28 must reconcile `tests/security/migrations-guard.test.ts`.

## Branch `feat/m17-inventory-procurement-claude`: Module 17 Inventory and Procurement (20 Dec 2026, pushed, NO PR, NOT merged, migrations NOT applied anywhere real)
- Status: **functionally complete for the approved scope** (backend 20 Dec, screens and integrations 20 Dec second session). Not production ready: nothing deployed or applied to real data; screens not clicked through in a real browser. Full report: `docs/MODULE_17_INVENTORY_PROCUREMENT_REPORT.md`.
- Screens: principal portal `/portal/principal/{inventory,procurement,assets}` (16 sections), linked from the principal menu. Three more migrations `20261219017006` to `017008` (read models, document references, notification events) and six more routes.
- Integrations: M12 via existing contracts; M16 compatible (workflow 6 passes with M16's migrations applied, skipped here alone); M18 gets `comms.notify.requested` events and must seed nine template keys (listed in the report), nothing delivered by M17; M25 is references only (no M25 exists in the repo); M28 prepared on `integration/m17-m28-campus-claude`, not merged, API lists not yet campus-filtered.
- Tests this session: UI/contract 93, completion 22, workflows 5, real PG17 9 of 9; full suite 2003 pass, 4 fail identically on `origin/main` (hero-studio, site-nonce-navigation, site-phone-header), build passes with scratch workarounds (report).
- Base `origin/main` `09fc27d`. Five additive migrations `20261219017001` to `017005` (031 and 036 untouched; `post_journal_entry` untouched): GRN replacement receiving and idempotency, inventory locations/transfers/adjustments/reconciliation, procurement-to-inventory links with exactly-once stock-in, quotation minimum/comparison/exceptions and journal validation, asset provenance and idempotent capitalization.
- 13 new API routes under `/api/v1/inventory/*`, `/api/v1/finance/procurement/*`, `/api/v1/assets/capitalize` (listed in the report). Existing shapes only gained optional fields.
- Behaviour changes callers will notice: a short delivery leaves the PO `partially_received`; adjustments through `POST /inventory/transactions` are refused (use `/inventory/adjustments`); the counter cannot approve a stock audit; a PO needs 3 quotations or an approved exception (per-school setting, 0 turns it off); payable journals must match the invoice and credit only the payable account.
- Verified on disposable PG16/PGlite with synthetic data: typecheck, lint (0 errors), full suite 120 files / 1893 tests, real-PG concurrency suite (`tests/db/module17-concurrency.pg.test.ts`, needs `DATABASE_URL`), migration replay, M16 compatibility in a scratch checkout. Not run against production data.
- Owner must: approve and apply the migrations (back up first; no automatic backups), choose each school's quotation minimum before go-live.
- Merge note: whoever merges second between this branch and `fix/m16-final-remediation-claude` must add the other's tables to the expected list and count in `tests/security/migrations-guard.test.ts`. M16's `library-m16-lockorder` negative control is timing-flaky (about 1 in 10) with or without M17.
_Last updated: 20 Dec 2026._
_Last updated: 17 Dec 2026 (night)._

## PR #47 re-audit follow-up (18 Dec 2026)
- Real CI on `e0592cd` failed 4 tests that still expected the old HQ gate; assertions updated. An HQ role that is present but unknown is now refused (`hqCan`, `hqRoleOf` return "unrecognised"); only an absent role takes the legacy platform-admin default. Still open: rehearse 061 and 062 on a production-schema copy; RLS honours extra roles school-wide by base role.

## Branch `feat/authz-v2`: identity, authorization and governance (steps 2-6), NOT merged, migrations 061 and 062 NOT applied

Plan and audit: `docs/architecture/authz-v2.md`. One decision engine for every surface; nothing a user had before changes.

- **Engine** `lib/authz/engine.ts` (pure): tenant isolation → status → role sources (main role, extra roles, temporary
  grants, group roles, HQ support sessions) → scope/ABAC reach (school, campus, department, class/section, subject,
  student, own) → decision with a reason. `decideApproval` adds separation of duties. `dataScope` filters lists.
  Loader `lib/authz/load.ts` (server; tolerates the 061 tables being absent = fewer rights, never more).
- **Wired in**: `requireTenantPermission` (API), `requireAdmin` and `runAdminAction` (console). Fast path unchanged: the
  main role decides exactly as before (an exhaustive test compares every role × designation × permission with `canAs`);
  extra roles and grants are loaded only when it says no.
- **Migration 061** (`supabase/pending/20261217000061_authz_governance.sql`): campuses, departments, school groups and
  their schools and people, `membership_roles` (many roles, one account), `access_grants` (≤ 90 days, revocable),
  `approval_requests` + `approval_decide` (effect applied in the same transaction), `student_transfers`,
  `guardian_verifications`, `platform_admins.role` (existing super admin → owner), `platform_support_sessions`
  (≤ 8 h; write needs a second HQ person), self-approval triggers on leave, payroll and substitutions (these were
  possible before: a principal could approve their own leave), RLS helpers honour extra roles, audit triggers, and
  `authz_expire_sweep` (run by `/api/cron/daily`). Tested on real Postgres over today's schema: `tests/db/authz-governance.test.ts` (22).
- **Workflows** `lib/modules/workflows`: guardian verification, transfer, promotion request, substitute teacher,
  temporary access; leave and payroll keep their tables (guarded by triggers). API: `/api/v1/approvals`,
  `/api/v1/approvals/[id]/decision`, `/api/v1/access-grants/[id]/revoke`, `/api/v1/authz/me`.
- **Portal families** `lib/portals/families.ts`: `/portal/workspace` (every portal a person's roles open, plus requests
  and approvals) and `/portal/dept/[dept]` for examinations, admissions, finance, HR, library, transport, reception and
  medical, resolved per person. Group (trust) portal `/portal/group/[slug]`, read-only with live counts.
- **Console** Roles and access: additional roles, temporary access, campuses and departments, pinning a role to a
  campus or department. **HQ**: `/hq/team` (only the owner changes HQ roles), `/hq/groups`; HQ support replies now need
  `hq:support.reply`.
- Tests: `tests/authz-engine.test.ts` (21), `tests/authz-workflows.test.ts` (21), `tests/authz-load.test.ts` (9),
  `tests/hq-gates.test.ts` (7), `tests/db/authz-governance.test.ts` (22), `tests/db/authz-attacks.test.ts` (19, the audit's adversarial tests).

**Security remediation after the independent audit (PR #47, 17 Dec 2026).** Read this before enabling anything new:
- **Migration 062** (`supabase/pending/20261217000062_authz_hardening.sql`) is applied right after 061. Rollback for both:
  `supabase/rollback/20261217000061_062_authz_rollback.sql` (kept out of `pending`, so nothing runs it by accident; data in the new tables is lost).
- **HQ**: every HQ page, action and API route names a specific `hq:` permission (`requireHqPermission`, `requireHqPermissionApi`).
  Only `app/hq/layout.tsx` and `app/hq/team/page.tsx` use the plain platform-admin gate. `tests/hq-gates.test.ts` walks `app/hq`
  and `app/api/v1/hq` and fails if a new route has no named permission. A row without a role is `platform_admin`, which
  cannot suspend schools or manage billing; the existing production admin is the owner, so nobody loses anything.
- **Scoped access is switched off.** Temporary access can only be school-wide, and a role cannot be pinned to a campus or
  department, because the school's pages do not apply scopes yet (a scope would read as school-wide). Refused in the service,
  ignored by the loader, forbidden by the database (`access_grants_school_only`, `membership_scopes_no_role_pin`), and the
  Roles page says so. Turn it back on only together with resource-level checks in the handlers.
- **Fail closed.** A failed read of `membership_scopes` throws (`AuthzLoadError`), and every caller turns a throw into a refusal.
  Failed reads of things that only give rights (extra roles, grants, sections, children) count as empty.
- **Never lent out:** `access:grant`, `roles:assign_extra`, `org:manage`, `approvals:decide`, `console:roles.manage`
  (`NON_DELEGABLE_PERMISSIONS`; the same list in the database, held equal by a test).
- **`approval_decide` checks the decider's authority in the database**: promotions, transfers and temporary access need
  the principal or super admin; routine kinds also admin staff and accountants. Teachers, parents, students and trustees decide nothing.
- **Separation of duties** on INSERT and UPDATE for leave and payroll: approver or reviewer must be an active member of the
  same school, never the applicant or preparer, and cannot be rewritten after the decision; payroll goes
  draft → pending_approval → approved → locked with no skipping.
- **Audit trail:** the creator is recorded on creation; campuses, departments, group schools are in `dpdp_audit_logs`; groups and
  group memberships (no school) are in the append-only `group_audit_logs`.
- **Duplicate pending requests** are refused (same school, kind, requester, subject and content).

**Limits still true (disclosed on purpose):**
- Guardian verification and student transfer are **advisory only**: approving one records the decision and the audit trail, but
  does not yet restrict what an unverified guardian sees, and a transfer does not move the student (section, campus) or end
  enrolment. Staff must still do the move. `campus_change` is the same.
- RLS honours an extra role by its base role, school-wide (`private.is_tenant_member`, `private.member_role_in`). The ~385
  older `security definer` functions still read only the main role. So an extra role can be honoured by RLS where an
  older function refuses (never the other way for a pinned role: those no longer exist). Moving the old functions to the helpers is follow-up.
- A pin on a **main** role (rows in `membership_scopes` with no role id, from before 061) is not applied by the fast path
  either; the pin form is removed and the page says so.
- `has_access_grant` is defined for future policies and no policy uses it yet.
- No fee-waiver write path exists; waivers are not raised through approvals yet.

**Owner steps, in order:** review the PR → yes to merge → back up the database → yes to apply 061 → build → deploy.
The code can deploy before 061: the new screens then say the database update is pending.

**Not done yet (honest list):** department screens for examinations, library and medical (their portals show requests
only); HQ support-session screens (table and rules exist, no UI); MFA for privileged roles; moving the ~385 older
database functions that check `m.role` inline onto the helpers (they ignore extra roles: can only refuse, never
over-grant); completing an approved transfer (moving the student) is still a manual step; group people get no school
console (read-only overview only); remaining HQ pages still use the general HQ gate, not per-permission checks.

**Known risks:** `principalFor` adds two parallel reads when the main role says no (only then); the HQ groups page finds
a person by email by paging the auth user list (fine at today's size).

## Branch `fix/otp-length`: emailed code is 6 to 8 digits (18 Dec 2026, local only, NOT pushed)
- Owner correction: the 6-digit code stays (code and link, as before). The real bug: the project's email-code length is 8, so emails carried 8 digits while the forms (`maxLength 6`, `\d{6}`) and actions rejected them. Fix: `lib/auth/otp.ts` and `otp-format.ts` accept 6 to 8 digits in sign-in, sign-up and reset (main site and school sites); copy says "code", not "6-digit".
- The link-only change (PR #48) is reverted on this branch. `prod-build` currently holds the link-only build (`6c147e5`): do not deploy it; the last good build is `9da95ad`.
- Owner can also set Supabase "Email OTP length" to 6 (Auth settings, owner only) so emails show 6; the code works with either.

## Branch `feat/m1-website-backend`: Module 1 backend (19 Dec 2026, local only, NOT pushed, migration 063 NOT applied)

Publishing workflow with revisions and approval, redirects, durable enquiry receipts, website cache consumers, scheduled publishing. Details in `docs/handoff/websites.md`. Verified on a real PostgreSQL 16: 59 migrations replay, 67 SQL checks, parallel publish and scheduler runs; full vitest 1,868 passed; typecheck and lint clean; production build not run. Slice 2B adds migration 066 (website asset lifecycle). Slice 2A.1 adds 065. Slice 2A adds migration 064 (public sitemap rows, authorised circulars, approved disclosures, certificate adapter and policy flag). Waits for the owner's yes before push, PR or applying 063. Adds optional env vars `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` and a cron call to `/api/cron/site-schedule`.

Slice 2B.1 (migration 067, local, NOT applied): the legacy media publication bypass is closed (legacy upload routes, `campus_media` consent flag, logo key, gallery reader). Read `docs/handoff/MODULE_1_SLICE_2B1_HANDOVER.md` first: it lists what the owner must do after a deploy (run the legacy media report and secure per school), what could not be verified locally (real storage and CDN) and what remains open (Module 4 consent, Module 30 scanner, announcement attachments). Next planned: Slice 2C (versioned enquiry forms), not started.

**Module 1 final run (migrations 068 to 071, local, NOT applied; branch pushed only after acceptance, no PR, no merge, no deploy).** Registry-only attachments and per-school legacy cutover (068), versioned forms, consent records, attribution and abuse control with recoverable CRM hand-off (069), custom domain lifecycle with ownership proof, certificate monitoring and canonical address (070), privacy-safe analytics (071). Verified on real PostgreSQL 16 (67 migrations replay, all SQL suites and concurrency checks pass), full vitest 2,046 passed, typecheck and lint clean; production build not run. Read `docs/MODULE_1_FINAL_COMPLETION_REPORT.md` first: verdict, routes, permissions, external dependencies (Modules 4, 30, 37, certificate provider, CDN), cutover steps and the one open follow-up (redirect of secondary domains in `proxy.ts`). New crons: `/api/cron/site-forms`, `/api/cron/site-domains`, `/api/cron/site-analytics`. New optional env names: `DOMAIN_CNAME_TARGET`, `DOMAIN_A_RECORDS`.

## Branch `feat/m02-admissions-crm-claude`: Module 2 admissions and enquiry CRM backend (20 Dec 2026, local commit then push of this branch only; migrations 072 to 075 NOT applied; no PR, merge or deploy)

Leads, versioned application forms, applications, documents, assessments, merit lists, seats and waitlist, offers, application fee, student hand-off queue, comms outbox, dashboard, privacy erase; maker-checker approvals; family access by hashed link token. 29 tables, 59 functions, 48 staff endpoints, one family route, one cron route. Full detail and test evidence in `docs/MODULE_2_ADMISSIONS_CRM_FINAL_REPORT.md`. Verdict: BACKEND PARTIALLY COMPLETE, because the ports to Modules 3, 11, 18 and 25 are fail-closed with no implementation yet. `npm run build` unverified in the sandbox (fonts 403). One unrelated pre-existing failing test: `financial-intelligence-3b` (also fails on `dfc9a2f`).

## In `main` (merged)

| PR | What |
|---|---|
| 24 Dec 2026 | S13 follow-up (branch fix/s13-campus-scoped-related-reads): student detail, guardian directory, M4 listings and student/guardian-id guards are campus-scoped in SQL (migration 20261231000370); routes call `getStudentFor`, `listGuardiansFor`, `fam_list_scoped_v1`; guard test keeps routes off the unscoped service methods; remaining unscoped paths in `docs/S13_CAMPUS_SCOPED_READ_SECURITY.md` |
| #38 | School sites: academics, notice and gallery tabs swap their section in place (`components/site/SoftSwap.tsx`, `data-soft="<key>"`), no page reload |
| #37 | Aira: end chat and new chat, idle question at 3 min and close 2 min later, personal questions become requests with a reference (`R-XXXXXXXX`), tricolour ribbon |
| #36 | School sites: header drop-downs, Mission and vision (`mv`) and News and achievements (`achv`) sections; migration 054 (applied 12 Dec 2026) |
| #35 | Phone menu fix (class collision with `styles/themes.css`) |
| #32-#34 | HQ website editor (migrations 052, 053), Hindi demo enquiry form, bilingual fields and Hindi demo content |
| (this session) | Aira in Scholar Pro and Enterprise, add-on prices on the pricing page, switched on by any platform admin once bought (migration 050); Aira answers from the website notice board, transport, results and faculty; latest-notices answer |
| (this session) | Name faces: each school picks its assistant from 295 curated names, each with its own robot face (`lib/aira/name-faces.ts`); default assistant Vidya; migration 049 |
| #28 | Aira becomes a separately billed service (`aira_assistant`) that only the super admin switches on; migration 048; pricing extra "School personal assistant (Aira)" |
| #27 | `CLAUDE.md`, `HANDOFF.md` and the area guides |
| #26 | Pre-school sites: 79 designs, pre-school sign-up, contact buttons and phone bar, Aira on pre-school pages, enquiry class fix |
| #25 | Theme picker: layout links do full page loads (fixed blank swatches and colours after switching layout) |
| #24 | Aira answers from the school profile and the published website from day one |
| #23 | Aira, the school assistant, on every school website and portal (migration 047) |

## Deployed 17 Dec 2026

The owner deployed build `6c0bbad` (main `60842f3`: #41 school sign-in, #42 roles step 1, #43 sections and student
details forms, #44 website content editing); checked live the same day. Migrations 055-058 applied with Supabase's own
tool (not `npm run db:migrate`: check both records before its next run). CI: "Upload smoke report" now keeps reports 1 day and
cannot fail a run (`continue-on-error`); the old 7-day reports (about 1.1 GB) expire by 19 Dec.

## Built for deploy: `prod-build` = `a30f87d` (main `f8a1f2c`, PR #45). Rollback point: `6c0bbad`.

## Branch `feat/school-support`: Help from DronaIQ (school tickets), migration 059 APPLIED 17 Dec

Schools raise tickets from the staff console (`/admin/support`, new console right `support.use`: principal, office,
accounts) and follow one conversation per ticket; the DronaIQ team answers in Founder HQ (`/hq/support/schools`),
setting the status (open, being worked on, waiting for the school, resolved, closed). New tickets and school replies
alert Telegram when configured (`lib/eklavya/telegram.ts`). Separate from Eklavya's visitor tickets. Service
`lib/modules/school-support/service.ts`; migration `supabase/migrations/20261217000059_school_support_tickets.sql`
(applied with the owner's yes). Tests: `tests/school-support.test.ts`.

## School sign-in v2 and logo (PR #45, merged)

Owner's feedback: the dark glossy sign-in looked wrong. Rebuilt like the platform's own sign-in: light page tinted
with the school's colours, a panel in the school's colours (wide screens), light card, large rounded fields and a
56 px rounded button with an arrow. Principals upload the school logo (Website content → School logo,
`components/admin/LogoUpload.tsx`); stored as `brand_config.logo` by `school_set_logo` (migration 058, applied with
the owner's yes) and shown on the sign-in pages, the student details form and the website header. School pages' tab
titles no longer carry the platform name (`app/sites/[tenantSlug]/layout.tsx`).

## Custom domains (next, waits on owner setup)

Cloudflare for SaaS (100 custom hostnames free, then $0.10 a month each) issues certificates for schools' domains.
Host header override is Enterprise-only, and MilesWeb shared hosting answers only for domains added in its panel, so
a small Cloudflare Worker must forward school domains to dronaiq.in with the original host in a signed header. Owner
first: move dronaiq.in DNS to Cloudflare (free plan), enable Cloudflare for SaaS, and ask MilesWeb whether the app has
a dedicated IP or answers for any host. Domain sales: ResellerClub API (sandbox available). Nothing built yet.

## PR #42 `feat/rbac-step1` (roles step 1): migration 055 APPLIED to production 17 Dec 2026

- Plan: `docs/architecture/rbac-audit-and-plan.md` (audit of roles, permissions and tenant isolation, six steps).
- One permission engine: the console capabilities of `lib/admin/roles.ts` are now `console:*` permissions in
  `lib/auth/rbac.ts`, with exactly the old grants (pinned by `tests/rbac-catalog.test.ts`); every existing role keeps
  exactly its rights (checked against `main`).
- `lib/auth/roleCatalog.ts`: 66 roles in 7 tiers (platform, group, school, department, teaching, non-teaching,
  community). School roles are designations on one of the 8 database roles and can only narrow it, so RLS needs no
  change. Platform and group roles are listed but not assignable yet (steps 3 and 4).
- Memberships are read in one place (`lib/auth/memberships.ts`); API routes, portals and the console check
  `canAs({ role, designation })`. Until migration 055 is applied, designation is always null: no behaviour change.
- Migration 055 (`supabase/migrations/20261217000055_membership_designations.sql`, applied with the owner's yes):
  `tenant_memberships.designation`, server-only `membership_scopes`, audit-log trigger on designation changes. All 6
  memberships have no designation, so nothing changed for anyone.
- **Roles and access** screen in the staff console (`/dashboard/roles`, owner's yes 17 Dec): the principal gives each
  person a role from the catalogue or clears it. Needs `roles.manage` (principal and school super admin; not vice
  principal). Rules in `lib/admin/roleAssign.ts`: not your own role, only active accounts, only roles that fit the base
  role, never platform or group roles. Each change is audit-logged with the actor. Tests: `tests/roles-access.test.ts`.

## Branch `feat/school-site-editor`

- **Website content** in the staff console (`/admin/website/content`, principal and office, `website.manage`; owner's
  request 17 Dec, so the "admin console waits" rule is lifted for this page): photo library, every section's text
  (notices, principal's message, admissions, faculty, gallery, header, footer) with the same editor as Founder HQ, and
  fonts (303 heading, 290 text, from the Look layer: `lkh`, `lkt`) and text size (`fsz`: s, m, l, xl; scales the
  site from the root, `public/site-layouts/base.css`, `LAYOUT_CSS_VERSION` 16).
- Migration 057 `supabase/migrations/20261217000057_school_site_content.sql` (APPLIED 17 Dec 2026 with the owner's yes): `school_set_site_block`,
  `school_add_media`, `school_update_media`, `school_delete_media` (same as migration 053 but for an active principal,
  office or school super admin of that school), and `fsz` added to `school_set_site_design`.
- Upload link `app/api/admin/site-media` (school from the session). Migrations 055-057 were applied with Supabase's own
  migration tool, not `npm run db:migrate`: check both records before the next `db:migrate`. Tests: `tests/school-site-editor.test.ts`.
- Docs to update after merge: `docs/handoff/websites.md` "Not built yet" (school editing is now built).

## Branch `feat/sections-and-student-form` (on top of `feat/rbac-step1`), NOT pushed

- **Classes & sections** tab in Students & Staff (`components/people/ClassesTab.tsx`): add any sections to one class
  or to several at once ("A-H", "1-4", or own names such as Ganga, Yamuna; Hindi works), rename, remove (only empty
  sections). Parser `lib/academics/sectionNames.ts`. Uses the existing `/api/v1/academics/sections` routes.
- **Student details forms** (migration 056, APPLIED 17 Dec 2026 with the owner's yes):
  the class teacher (or office) makes a 30-day form link per section (`/s/<slug>/student-form/<token>`, school-branded,
  works on a custom domain, token stored only as a hash) and shares it on WhatsApp; families fill it on the phone;
  check 1: the class teacher of that section (or office) marks it checked, correcting fields if needed; check 2: the
  principal or office (`admissions:enroll`), a different person, approves with the admission number, which creates the
  student, guardians and enrollment through `sis.createStudent`. Download for Excel at every step. No Aadhaar asked.
  Files: `lib/student-intake/`, `lib/modules/student-intake/service.ts`, `app/api/v1/student-intake/`,
  `components/people/IntakeQueue.tsx` (console tab "Student details" and `/portal/teacher/student-details`),
  `components/auth/StudentDetailsForm.tsx`. New permission `student_intake:verify` (teacher, office, principal).
  Tests: `tests/section-names.test.ts`, `tests/student-intake.test.ts`.

## School sign-in (merged as #41)

- **Each school's own sign-in** at `dronaiq.in/s/<slug>/login`, `/forgot-password`, `/reset-password`
  (`app/sites/[tenantSlug]/login/actions.ts`, `components/auth/SchoolAuth.tsx`, `SchoolAuthShell.tsx`,
  `school-auth.module.css`). School name, initials and the school's own palette; no platform name, no Google, no email
  code: email and password only. Strong passwords on reset (`lib/auth/password.ts`). Only people with an ACTIVE
  membership in that school get in: anyone else gets "Incorrect email or password." and is signed out, so the page never
  confirms who belongs to a school. On success the school is remembered (`dq_admin_tenant`) and each role goes to its own
  home (`postLoginDestination`). On a school's own domain the pages redirect to the platform host, because the portal's
  session cookie lives there. Every "Portal Login" link on school and pre-school sites now points there
  (`schoolLoginHref` in `components/site/types.ts`). The email reset link returns to the school's page
  (`app/auth/callback/route.ts`). Tests: `tests/school-signin.test.ts`.
- Limits: the reset email itself still comes from the single auth email template (per-school email needs our own mail
  sender). Someone who opens `/dashboard` signed out still lands on the platform's `/login`.
- In this workspace `vitest` cannot start (its native `rolldown` binary is missing and package installs are off); the new
  tests ran through an esbuild stand-in (18/18). CI runs the full suite on push.

## Earlier branch `phone-header-dock` (merged as #40 and deployed)

- **Responsive school header** (`HeaderBlock`, base.css "Responsive school header"), every layout and nav bar design:
  below 1024px one row (logo and name shrink, name at most two lines, affiliation one line; Apply and Menu never shrink);
  below 480px short labels ("Apply", "Aff. No.", menu icon only). The menu now shows wherever the link row is hidden
  (before, tablets 768-1023px had neither). CBSE Disclosure and Portal Login move from the phone utility bar into the
  menu. From 1024px the nav bar design decides (design 3 keeps its two rows). Checked: 12 layouts, 13 nav designs x 3
  colour styles, Hindi and 4 top bar designs at 320/360/375/390/430/768/1024/1440 (Chromium; iOS Safari not tested,
  WebKit could not be downloaded in the workspace).
- **Phone dock** (`components/site/PhoneDock.tsx`, base.css "Phone dock"): floating glass pill in the school's colours,
  Home, Call (or Notices), raised round Apply, WhatsApp (or Contact), Login. Contrast 4.5:1 on all 147 palettes even with
  black or the brand colour under the glass. Aira's phone button moved up to 92px; the demo picker sits left at 92px.
- **Aira request form on phones**: side-by-side fields could not shrink below an input's built-in width, so the form
  overflowed and slid left when a field was focused; fixed with `minmax(0,1fr)` and one column below 480px.
  `AIRA_CSS_VERSION` "4", `LAYOUT_CSS_VERSION` "15". Tests: `tests/site-phone-header.test.ts`.

## Merged 12 Dec 2026: the owner's 120 hero designs (PR #39, build `6dfcc58`)

- The owner's 120 hero designs (`design/owner/hero-120-designs.html`): 20 layouts × 6 finishes, ids
  `hx-<layout>-<finish>[-o<1-6>][-b<1-6>][-h<1-4>]` (overlay, buttons, highlight). `lib/site/heroes/studio.ts` (list,
  ids, the file's contrast rules run on the server from the school's palette), `components/site/hero/HeroStudio.tsx`,
  `public/site-heroes/hx.css` generated by `python3 scripts/site/hero-studio-css.py` (every rule scoped to `.site-root .hx`).
  Chosen in the demo picker ("Hero design"); saved as `brand_config.design.hero` (no migration). Premium, like the other
  hero designs. Contrast tested on all 147 palettes × 20 layouts × 6 overlays (`tests/hero-studio.test.ts`).

## Earlier (11-12 Dec 2026 sessions; merged and deployed)

- Seven more 60-design sections from the owner's files: principal's desk, academics, notice board, admissions and
  enquiry form, faculty and achievements, photo gallery, top bar (`D1`..`D60` each; `Studio2.tsx`, `Studio2Client.tsx`,
  CSS `desk, acad, notice, admf, facu, gal, topbar`). They show only the school's own data (no sample toppers or reviews).
  The converter (`scripts/site/studio-css.py`) now splits selector lists correctly, so the older studios' finishes were
  regenerated and now apply as the owner drew them. `SECTIONS_CSS_VERSION` is "4".
- **Look layer** from the owner's Look Lab v2 (`design/owner/look-lab.html`), kept apart from the section designs:
  163 card styles, 254 page backgrounds, 104 motions (reveal, loops, backdrop motion, text effects), 11 heading and 9
  text fonts, and the Look Lab colours (`lab-<n>` palettes, only those passing the site's contrast checks; premium).
  Saved as `lks, lkb, lka, lkh, lkt` (1-based positions) in `brand_config.design`. Generated by
  `node scripts/site/look-data.cjs` into `lib/site/look/{names,data,labSeeds}.ts` and `public/site-look/look.css`
  (bump `LOOK_CSS_VERSION` in `SiteFrame.tsx` when it changes). Cards = `.surface-paper/.surface-glass/.surface-spotlight`
  outside studios (`dq-*`) and the header; buttons keep the school's own button design. Fonts are only the faces the site
  already ships (CSP allows fonts from the site itself); to add one, add its .woff2 to `app/fonts`, register it in
  `app/layout.tsx` and `lib/site/look/fonts.ts`.
- Migration `20261211000052` (applied 11 Dec 2026): `school_set_site_design` accepts the seven new section keys and the five
  Look keys.
- Website content editor for the DronaIQ team, in Founder HQ: `/hq/schools/<id>/website` (linked from the schools list).
  A photo library (upload, album, caption, description, students and consent, show or hide) and an editor for every
  section and field of the site (`lib/site/editor/fields.ts` covers every key in `lib/site/blocks.ts`, a test checks it),
  English and Hindi side by side, photos picked from the library. Saves are checked against the block schema and go
  through migration `20261211000053` (applied 11 Dec 2026): `hq_set_site_block`, `hq_add_media`, `hq_update_media`,
  `hq_delete_media`, platform admins only, audited. Uploads use `POST /api/v1/hq/media/upload-url` (platform admin,
  same origin, rate limited, images only, into the school's public folder). Deployed 11 Dec 2026 (PR #32, build `0628f9f`); checked live on /demo with every new section, Look and accent choice.
- Check-up (11 Dec): section and Look stylesheets now cache for a year (always linked with `?v=`), Look fonts for a month;
  public school pages add only 5 KB of new script; `npm audit --omit=dev` clean; photo keys cannot climb out of the
  school's folder. The design pickers are about 130 KB of script (names of every design and font), on setup pages only.
- Second pass (owner: "every design, font and background implemented"):
  - Top bar: all 5 ticker modes and 6 light effects (ids `D<n>-A<1-5>-E<1-6>`, `parseTopbar`; client island `TopbarTicker`).
  - Fonts: all 303 heading and 290 text fonts of the Look Lab, self-hosted (CSP: fonts from the site only) by
    `node scripts/site/look-fonts.cjs` from Fontsource npm packages into `public/site-look/fonts` (Latin 400/700 woff2,
    13.6 MB, loaded only when picked) and `lib/site/look/fontList.ts`.
  - The file's 1,000 ready-made looks (`LOOK_PRESETS`, `lib/site/look/presets.ts`): one pick sets style, colours,
    background, motion and fonts (demo picker, sign-up, admin Website design).
  - Kicker and menu-underline text effects (mapped to `.site-kicker` and the header menu). Not ported on purpose: the
    3 dark styles and the blob backgrounds (the owner's light-only file drops them; "parallax blobs" moves only those).
  - Gallery category chips from the school's photo albums (`?album=`; only with 2+ albums). Schools cannot yet set an
    album in the admin console (its UI is left as it is): albums come from provisioning.
  - Notice board class filter was already there. `SECTIONS_CSS_VERSION` "6", `LOOK_CSS_VERSION` "2".
  - **Accent colours** option (`acc`): 42 colour families × 5 strengths = 210 (`ACCENT_SETS`, ids `<family>-<1-5>`,
    "off"; unset = Classic pastels, Subtle; old values subtle/lively still read). Soft pink, green, yellow, blue, lilac
    and gold made from the palette (`softTones`/`softBands` in `lib/site/design.ts`, contrast-tested on all 570
    palettes × 210 combinations),
    CSS in `public/site-sections/soft.css`. Notice categories keep one colour each (`categoryTone`), academic stages,
    admission steps, vision/mission, faculty initials, album chips; strengths 4 and 5 add faint section bands (not with a Look
    background). Red is left for NEW notices only.
- Known gap: one test (`desk-modules-services` complaints overdue) fails on clean `main` as well.

## PR #30 (merged 11 Dec 2026, built to `prod-build` d608ce4; rollback point 774370c; owner deploys on the server)

- Fix: links into the demo and school pages are full page loads (blank palette swatches and wrong colours after opening
  a design from the marketing site); phone menu in the school header.
- 117 nav bars, 70 button styles, numbers strip, why choose us and facilities (20 × 20 each) from the owner's design
  files, previewable on the demo with the picker.
- Nine more sections from the owner's files: admissions, events calendar and clubs as bento grids (56 layouts × 8 styles
  × 6 backgrounds each) and FAQ, campus tour, accreditations, news and alumni, contact and map, footer (60 designs
  each). Every design is choosable at sign-up (step 2, "Choose every part of your website") and on the demo picker;
  saved in `brand_config.design`. Sections show only what the school has filled in.
- All 70 button designs of the owner's file; the contact section embeds the map (CSP `frame-src` allows
  `https://www.google.com/maps` only).
- Admin console page **Website design** (`/admin/website/design`): a school's principal or office changes layout,
  colours, nav bar, buttons and every section design. Migration 051 (`school_set_site_design`) is applied to
  production (11 Dec 2026, owner's yes); a random user is refused.
- Demo content written to production with the owner's yes: clubs, admission questions and alumni for `demo-cbse`
  (`scripts/site/demo-cbse-site-extras.sql`, re-runnable).

## Production database

- Migrations 047 to 051 are applied (through Supabase's migration tool, as 047 was).
- Aira (`aira_assistant`) is on only for the demo school `demo-cbse` (as an add-on, website and portals). Since migration
  050 any platform admin switches it on in HQ once a school buys it; Scholar Pro and Enterprise include it.
  `platform_admins.is_super` (tcsshubham5@gmail.com) is kept but no longer gates Aira.
- The demo school's saved look: hero design `cinematic-fullscreen` (`brand_config.design.hero`).
- Security review (11 Dec 2026): every table has row-level security; no table is readable or writable by visitors
  or signed-in users directly; every privileged function pins its search path and is callable only by the server;
  no public storage bucket; production dependencies have no known vulnerabilities (`npm audit --omit=dev`). Supabase's
  advisor lists 8 server-only tables (row-level security on, no policies: intended) and "leaked password protection
  off", which Supabase offers only on the Pro plan.

## Waiting on the owner (Claude has no server access)

1. **Aira on the server, once, before the restart:**
   ```
   ulimit -n
   mkdir -p ~/data/aira && chmod 700 ~/data/aira
   grep -q AIRA_VISITOR_SALT ~/.dronaiq.env || echo "AIRA_VISITOR_SALT=$(openssl rand -hex 32)" >> ~/.dronaiq.env
   ```
   If `ulimit -n` is below 4000, add `AIRA_CHAT_JOURNAL=delete` and `AIRA_CHAT_MAX_OPEN=300` to `~/.dronaiq.env`.
2. **Deploy** the latest `prod-build` (command in `CLAUDE.md`, as `dronaiq_1`). Latest build 12 Dec 2026: `6dfcc58` (main `16ab770`, PRs #35-#39).
   Then, on the owner's yes, refresh the demo content (`npx tsx scripts/refresh-demo-sql.ts`; Hindi content and drop-down nav).
3. **Nightly Aira job** (crontab, 00:30 IST if the server clock is UTC):
   `30 19 * * * curl -fsS -H "Authorization: Bearer $(grep ^CRON_SECRET= ~/.dronaiq.env | cut -d= -f2-)" https://dronaiq.in/api/cron/aira >/dev/null`
4. **Check live:** `dronaiq.in/demo` (Cinematic Fullscreen hero; switch layouts in the picker: swatches stay coloured),
   `dronaiq.in/s/demo-cbse` (open Aira: admission steps, fees, phone number), `dronaiq.in/demo/preschool` (79 designs),
   `/hq/schools` (the "Services billed separately" switch, super admin only), `/pricing` (the Aira extra).
5. **Rotate the MongoDB Atlas password** that a session printed on 11 Dec (that login belongs to the other product).
6. **PC folder** `C:\Users\Hello\Downloads\dronaiq` is on an old branch (`feat/cards-gate-alumni-desk-push`). Before
   working there: `git fetch`, `git checkout main`, `git pull`. Its untracked files are source material (design kits,
   images, `claude2.md`, `.v2.bundle`); nothing uncommitted is code.

## Decisions open (owner)

1. **Aira's price** ("priced by service" on the pricing page today) and how it is invoiced.
2. **Parent AI in the Growth plan:** Aira used to come with it; now Parent AI gates only the old chatbot API. Decide what
   Parent AI offers, or drop it from Growth.
3. Aira's AI wording (`AIRA_AI_MODE=rewrite` + `DEEPSEEK_API_KEY`): better phrasing and translation, costs per question.
4. B2 lifecycle rule to delete old Aira chat backups (`tenants/*/private/aira-chats/`) after the retention period.
5. A demo pre-school account (so `/demo/preschool` can show a live Aira): needs a production database write.
6. Leaked-password protection needs Supabase Pro.

## Not built yet

- Agent tools (MCP) so an agent given a school's details fills every field, picks the design and publishes the site: the
  owner asked for this as later work. Build them on the same calls the HQ editor uses (`hq_set_site_block`,
  `hq_add_media`, `school_set_site_design`) so the agent gets the same validation and audit trail.
- Moderation in Aira is rule-based, not an AI classifier.

## Recent sessions

| Date | Work |
|---|---|
| 24 Dec 2026 | S13: student list and CSV export are campus-scoped in SQL (`sis_list_students_scoped_v1`, migration 20261231000360); routes `/students` and `/exports/students` call `listStudentsFor`; unscoped `sis_list_students` only for the import duplicate check; student detail and guardian reads still school-level |
| 11 Dec 2026 | Seven section studios, Look layer, accent colours, HQ website editor (#32, migrations 052–053); Hindi demo form |
| 11 Dec 2026 | Assistant name faces (295 names and faces, default Vidya, migration 049) |
| 11 Dec 2026 | Aira as a super-admin-granted paid service (048); security review; demo hero; merged #24–#27; guides |
| 11 Dec 2026 | Aira (#23), handover in `claude2.md` (folded into this file) |
| 10 Dec 2026 | Premium heroes, palettes and plan gating (#22) |


## Remaining student-data access (branch `fix/s13-remaining-student-read-scope`)

Code `d905bbea`; docs in `docs/DRONAIQ_REMAINING_STUDENT_DATA_ACCESS_INVENTORY.md` and `…_SECURITY_REPORT.md`. Migration `20261231000400` (additive, functions only; **renumbered `20261231000450` on Candidate 1.2**). **Needs a decision before any merge:** migration versions `20261231000360` and `…370` on my S13 branches collide with `feat/dronaiq-platform-assurance-claude-code` and `integration/dronaiq-backend-trial-candidate-1` (different files, same versions). Nothing was applied to a hosted database. Not pushed to any other branch, no PR. Open items are listed in the report (certificate lists, RAG audience, `sis_children_for_user`, M4 mutations by id).

## Backend trial Candidate 1.2 (branch `integration/dronaiq-backend-trial-candidate-1-2`, 24 Dec 2026)

Not merged, no PR, not deployed, no hosted migration. Start with the 1.2 summary at the top of
`docs/DRONAIQ_BACKEND_TRIAL_CANDIDATE_1_REPORT.md`; test evidence is in `docs/DRONAIQ_INTEGRATION_TEST_RESULTS.md`.

**Waiting on the owner:** accountant sign-off before setting `FEE_OFFICE_POSTING`; retention schedule and legal review
for offboarding; campus policy for whole-term school operations and board export; recipient policy for in-app events;
frontend owner to fix Devanagari glyphs in `fix/def-shared-001-local-fonts` and to hand over Neon's lint fix.
## 17 Dec 2026, evening: CI made honest and green
- The red X's were two things: the GitHub artifact storage quota (the "Upload smoke report" step) and, hidden behind it, 8 real test failures from PRs #42-#45 (the Test step has `continue-on-error`, so it showed a green tick while the final Summary failed). All 8 fixed; the suite is 117 files / 1,849 tests, green.
- "Upload smoke report" is now `continue-on-error` with 1-day retention. GitHub still prints the quota error until old artifacts expire (they hold 7 days); it no longer fails a run. Look at the **Summary** step, not the individual ticks.
- Migration 060 applied to production: `school_support_messages` tenant FK + index, and the designation audit trigger now uses `(select auth.uid())`. Migration 055's file is unchanged; the guard test lists it as redefined by 060.
- The design save no longer clears the text size (`fsz`) set on the Website content page.
- prod-build is now `9da95ad` (main `0eca4a9`: sign-in v2, school logo, Help from DronaIQ). Rollback point: `a30f87d`. Deployed by the owner 17 Dec 2026, 19:30 IST; checked live (school sign-in title, Help from DronaIQ page).


## 31 Dec 2026: all-38 test pass (branch `integration/all-38-tested`, PR #50)
Full details: DRONAIQ_ALL_38_QA_REPORT.md and DRONAIQ_MIGRATION_PLAN_FOR_APPROVAL.md (kept on the owner's machine). Summary: 165 migrations apply fresh and as an upgrade from the 58 in production; 061/062 rollback verified; 29 real-Postgres suites pass; build and lint clean; the campuses collision between M28 028001 and authz-v2 061 is fixed in the 028001 file (safe only while 028001 is unapplied). Nothing applied to the hosted database. Open: M35 school-delete guard, M13 concurrency script, signed-in click-through (needs local GoTrue/PostgREST or a test project).

### 31 Dec 2026: runtime pass on the school console (local stack, demo principal)
- Local QA: run `qa-2026-12-31/run-local-qa.ps1` (clone `dronaiq-qa`, local Supabase stack, local-only `.env.local`; never the live project). Demo password has no `#`.
- Raw "Campus ID (UUID)" inputs in 13 admin forms now use `components/admin/CampusSelect.tsx` (falls back to a text box when the campus list is unavailable).
- Cafeteria dashboard: no more 404 banner on a school with no facility; shows the empty state.
- Finance overview called `/api/v1/finance/revenue` (no route); now `/api/v1/finance/revenue/analytics`.
- HR console list calls returned 405: added GET to `hr/employees`, `adjustments`, `fnf`, `loans`, `reimbursements` (staff see only their own loans and claims).
- Checked clean at runtime (no failed calls, no overflow): 36 dashboard main pages. Extended-day, safeguarding and student-support show the "Authorised duty required" screen for the principal until a duty is assigned.
- Still open: portal helpdesk raw UUID fields, integrations page restore decision, parent portal 404s (`/portal/parent/family`, `/preferences`), create/save checks beyond hostel, teacher/parent/student portals.
- Fixed after the runtime pass (all with tests): Cafeteria list shape, category status and item category (422 not 500); unmapped API errors are logged server-side as `[api] unhandled error`; Fees installment planner splits the total into 4 equal rows; class dropdowns use `classes.sort_order`; session lists use `academic_sessions.is_active` (still exposed as `is_current`); Create Event and activity forms use `components/admin/SessionSelect.tsx` and CampusSelect; `/api/v1/site/assets` returns 503 `storage_unconfigured` when storage is not set up; Transport Routes snapshot now includes `vehicles` and `staff` (the page crashed without them); 16 more raw campus inputs replaced by CampusSelect.
- Integrations page: keeps the new M30 catalogue, but again requires `integrations.view` and shows the locked-by-plan screen when the school has none of the four integration plugins. The old credential-bridge panel is not restored; the phase6 test no longer expects the WABA id on this page.
- Date-dependent tests (phase4 age-18, comms analytics) now use today's date.
- Still open: `/api/v1/trust` returns 500 locally (need the `[api] unhandled error` line); about 100 raw Student/Staff/Asset/Document UUID inputs need pickers; portal helpdesk raw UUIDs; parent portal 404s; M35 school-delete guard; M13 concurrency script; ~14 unverified wrong-column suspects (need a column list from the local DB); 107 migrations not applied to production (plan in DRONAIQ_MIGRATION_PLAN_FOR_APPROVAL.md; needs the owner's explicit yes).

### 31 Dec 2026: audit pass (branch `audit/senior-review`, after PR #50 merged as a68e64c)
- Parent, student, teacher and reception section pages (`/portal/parent/attendance` and the rest) returned 500 for everyone: a server file called `isFamilySection` and similar helpers that lived inside a `"use client"` file. Moved to plain modules (`components/{family,teacher,reception}/sections.ts`). `tests/unit/client-boundary.test.ts` now fails if a server file imports a non-component value from a client file; `studioClasses.ts` fixes the same bug for the website studio.
- A missing database function or table now returns 503 `database_not_ready` (not a bare 500) and logs `[api] unhandled error` / a readable line. `run-local-qa.ps1` pulls this branch and reloads the PostgREST schema after migrating.
- `components/admin/PersonSelect.tsx`: searchable student/staff picker replacing raw UUID inputs in 13 forms (falls back to a text box if the lookup fails). About 50 raw UUID fields remain (Asset, Document, Device, Case, Vendor, Agent, plain "Staff UUID"); the portal helpdesk (parent-facing) is untouched.
- Wrong column names fixed in console lists (with `tests/unit/directory-columns.test.ts`): Admissions (lead source key, application fee status, merit list and offer dates), Finance (accounting period name), Results (moderation proposed_at, student admission no.), Fees (student admission no., invoice gross).
- Scan results: 1,623 route files, 628 on `tenantRoute`; the 57 others are public-by-design or guarded another way. All 773 tables have RLS; all SECURITY DEFINER functions set `search_path`; no client file imports the service-role client; all 832 RPC calls name functions that exist.
- Known and deliberate: `lib/authz/load.ts` reads `membership_scopes.membership_role_id`, which exists only in `supabase/pending/20261217000061_authz_governance.sql`. That is one of the migrations not yet applied to the live DB; the authz loader fails closed without it, so apply the pending set before deploying.
- Fixed: doubled page title (49 pages; test `title-template`). Verified on screen as parent, teacher, student: section pages 200, unknown section 404, student picker lists matches. Still open: `/api/v1/trust` 500 locally (need the `[api] unhandled error` line), `/dev/cards` overflow at phone width, duty-gated modules not yet driven as a duty holder, in-memory rate limiters, no limiter in some public routes (aira/public, eklavya, webhooks).
- 31 Dec 2026 (later): `/api/v1/trust` 500 fixed (route handler read `params` when Next passes none; `tests/unit/trust-route-params.test.ts`). IT assets driven on screen as a duty holder: register device, raise fault with the device picker, assign technician, diagnose, repaired, self-verify refused (maker-checker holds). Open: an IT duty holder without `campus:read` gets a plain campus text box (CampusSelect reads `/api/v1/multicampus/campuses`; needs an IT-scoped campus list); tickets show the technician as an id prefix; vendor, room, document and facilities-asset ids are still raw boxes.
- 31 Dec 2026 (evening): swept all 222 `/dashboard/*` pages and 476 GET `/api/v1` routes as principal (no 500s; 404/422/503 all expected: no profile, name-a-hostel, no facility, storage not set up locally), then 45 duty-module pages as a duty-holding teacher. Fixed: compliance dashboard bounced duty holders (page demanded `cbse.view` + CBSE plugin; now like other duty modules, `tests/unit/compliance-page-gate.test.ts`); 41 forms still labelled their pickers "UUID" (relabelled; `tests/unit/picker-labels.test.ts`); IT assignments, cafeteria POS, meal plans and issuance showed a student list for staff targets (now staff picker). Still raw id boxes: plain Staff/User/Guardian/Vendor/Document/Case UUIDs in compliance, workflows, events, hostel, helpdesk. Needs owner: deploy, the 107 migrations, merge to main.

### 2026-12-31 late: picker sweep, campus route, write-path sweep (local QA stack)
- ~100 more raw-id inputs became named pickers (person, campus, session, asset, and `RecordSelect` for vendor, facility asset, location, inventory item, fee structure, exam term, hostel). `RecordSelect` falls back to a text box if its list is empty or fails.
- New `GET /api/v1/campuses` (any signed-in staff role). `CampusSelect` uses it; the old multicampus list is principal-only and left every campus picker as a text box for duty holders.
- Compliance dashboard no longer needs the CBSE or DPDP plugin, so duty-holding teachers are no longer bounced to `/dashboard?denied=1`.
- Sweep: 235 write routes sent an empty body as principal: 217x400, 15x422, 2x403 (role-specific), 1x200 (`facilities/maintenance`, optional date by design), **0x500**.
- Still open: applying the 107 pending migrations to the live DB (needs the owner's yes, a backup and the plan in `DRONAIQ_MIGRATION_PLAN_FOR_APPROVAL.md`); deploy; technician names in IT tickets; remaining raw id boxes with no search endpoint (documents, tickets, referrals, invoices, guardians, memberships, cases).

### 2026-12-31 night: deep write-path tests (local QA stack, principal)
- Passed with real data: transport (vehicles, drivers, routes, trips, stop alerts), events/activities, fees, finance (journals, reversal, period lock), HR/payroll (employee, structure, run generation, loans, reimbursements, adjustments, F&F, maker-checker), admissions (application to enrolment, repeat enrol is safe), medical (designation, condition, visit, supply receive/dispense, expired batch refused).
- Fixes: `migrations/...000530` (vehicle and staff create RPCs), stop-reached no longer 500s without WhatsApp, report functions volatile (`...000510`), library missing copies (`...000520`), events "Mark Completed" disabled until the end date, malformed ids give 404/422.
- New `dbFailure()` in `lib/api/errors.ts`: logs the real database error and maps 42501 to 403, 23505/23503 to 409, 23514/22023 to 422. Payroll approve by the preparer was a bare 500; it is now a 403 "whoever prepared a payroll cannot approve it" (maker-checker). Payroll slips stay editable while a run is `pending_approval` on purpose (the approver may correct them).
- Not yet write-tested: exams, recruitment hiring pipeline, alumni, communications, certificates, documents, inventory/procurement, results, multicampus. Parent-portal consent flow needs the parent login.
- Still needs the owner's yes: apply pending migrations to the live DB (backup and plan first), merge to main, deploy.
- 2026-12-31 later: exams fixed (grading scale was read through an embed PostgREST cannot resolve, so marks entry, report cards and term analytics returned 500 for every term; marks on a locked term is now 409 `session_locked`). Recruitment: a second application from the same email to one opening is refused (409). Checked clean: exams marks to lock and moderation (proposer cannot decide), inventory (items, stock, adjustments, audits need a second person), alumni profiles (self-verification refused, duplicates 409, archive/restore), certificates create/reject validation (download needs the vault, not set up locally).
- Decision kept: database rule messages are not sent to the browser (tests in `admissions-crm`, `multicampus-http`, `sprint2` require this), so a few conflicts show only "conflict". Services that want a readable reason throw `ApiError` or use `dbFailure()`.
- Still not write-tested: communications, documents, results, multicampus, the hiring pipeline (`/recruitment/hiring/*`), parent-portal consent.
- 2026-12-31 last: results, communications and multicampus write-tested. Results: policy create 201 (no bands 400); batch create 201, replay idempotent 200, calculate 200 (9 students), submit 200, self-approve 403 "maker-checker prohibits approving a batch you submitted", publish before approval 409. Fixed: a result policy with `requires_maker_checker` could be approved by its own creator; now 403 `self_approval_forbidden` (test `results-policy-maker-checker`), and policy approve logs the real DB error. Communications: config PUT, template create, broadcast create and bad audience (400/`invalid_audience`) work; send needs `communications_hash_secret` (local stack has none, 503 by design). Multicampus: create, duplicate, status, alias, placement, request and bad kind all behave; a new campus starts as `draft` and cannot be suspended (409, only "conflict" shown to the browser by the no-leak decision). 33 other GET routes in these modules return 200 (documents need the private vault, 503 locally).
- Still not write-tested: documents (needs vault), the hiring pipeline (`/recruitment/hiring/*`), remaining exam parts (papers, blueprints, OMR, seating, malpractice, supplementary), parent-portal consent.
- 2026-12-31 last+1: hiring pipeline write-tested up to the second-person steps: requisition create 201 and submit 200; JD and form create 201; candidate create 201 with consent (no consent 400, bad phone 400, same email replays the same candidate); consent record, document with a URL key 400, purposeful read 200 (short purpose 400). Maker-checker holds: requester cannot decide their own requisition, author cannot approve their own JD or form (all 403), so posting stays "only an approved requisition can be advertised" (422) until a SECOND approver exists. Remaining exam routes (rubrics, OMR, malpractice, supplementary, sessions, grading scales, reevaluation) give 400 on empty bodies and no 500s. Needs a second principal or admin user in the local school to test: requisition approval, JD/form approval, postings, applications, interviews, offers, handoff; payroll approval; policy approval.
- 2027-01-01: second principal added for local QA (`npm run qa:second-principal`, refuses non-local DBs, writes a throwaway password to the git-ignored `.qa-second-principal.txt`). With two principals the full approval chains passed: payroll run approve 200, lock 200, second lock 409, bank CSV matches slip and run totals; result policy approve 200 (creator blocked, 403), result batch approve and publish 200 (9 students, repeat publish is a safe replay); hiring: requisition approve, JD and form approve, posting create and publish, application (replay safe, duplicate 409, unpublished refused), stage moves, scorecard template approve, interview (cannot start in the past, scorecards need it to have started, out-of-range score refused, re-score replays), offer needs a completed interview, requester cannot decide, approve and release gives a one-time token, candidate accept works, reused or bad token refused, verification needs background-check consent, joining checklist waive, joining-ready, handoff created and approved by the other principal. Fixed: an interview or posting window that ends before it starts leaked the raw database constraint text; now a plain 400 from the schema (tests `hiring-date-windows`). CI test `financial-intelligence-3b` no longer depends on the time of day. Handoff claim and ack are worker-only routes (not exercised).

## 2027-01-01: recovered branch-only QA files into audit/senior-review
- Compared all 75 module worktree branches with this branch. 71 had nothing that was missing here. Brought in the 18 files that existed only on `qa/playwright-authenticated-browser-qa-neon`: Playwright browser QA (`e2e/`, `playwright.config.ts`, `scripts/qa/`, `tests/unit/qa-env-guard.test.ts`, seven `docs/DRONAIQ_BROWSER_*` and `docs/DRONAIQ_PLAYWRIGHT_*` notes), plus `@playwright/test` as a dev dependency and the `test:e2e*` and `qa:setup` or `qa:teardown` scripts.
- The QA guard refuses `*.dronaiq.in`, `*.dronaiq.com`, `*.supabase.co`, and any host not on loopback or `QA_ALLOWED_HOSTS`. Never point it at the live project.
- NOT brought in on purpose: two library migrations on `fix/m16-library-remediation-claude` (`20261219000048_library_management_completion`, `20261219000049_library_workflows`). They are the old numbering of migrations that already exist here as `20261219016001_library_management_completion` and `20261219016002_library_workflows`, and the 048 and 049 versions are taken by the exams migrations. Adding them would collide. Also not brought in: `20261231000400_platform_remaining_student_reads_scoped` from `fix/s13-remaining-student-read-scope`. Nothing is missing: its file is byte-for-byte identical to `20261231000450_platform_remaining_student_reads_scoped`, which is already in this branch and is now live.
- Also brought in the 8 reports that were only on `feat/frontend-assurance-program-neon`: `docs/DRONAIQ_FRONTEND_*` (38-module matrix, defect register, quality report, staging sign-off, business journey tests, intelligence readiness), `docs/DRONAIQ_ACCESSIBILITY_REPORT.md` and `docs/PROPOSAL_DEF_SHARED_001_LOCAL_FONTS.md`. They are point-in-time reports from that branch, not re-verified against this branch.

- Migration runner: `--dry-run` and `--status` are now fully read-only. Before, they still created the empty `dronaiq_ops.schema_migrations` table. A real run creates it, as before. Use `--baseline-through-version <14-digit version>` (not `--baseline-through`) for the live project, whose migrations were applied by hand: the last applied file is `20261217000060_migration_guard_fixes`.

## 2027-01-01: LIVE DATABASE MIGRATED (owner ran it from PowerShell)
- The owner applied the pending migrations to the live project (`xqyzctohmtlvsaklcdfv`) with `node scripts/apply-migrations.mjs --baseline-through-version 20261217000060`. Dry run first: 58 baselined, 110 pending. Real run: `Done: 110 migration(s) applied.`, no failures. A data backup was taken beforehand.
- Read-only check afterwards: `dronaiq_ops.schema_migrations` holds 168 rows (58 baselined, 110 applied by the runner), last version `20261231000530`. `membership_scopes.membership_role_id` exists. 784 tables in `public`, none without row-level security. 6 tenants, as before.
- From now on, migrations on the live project go through `npm run db:migrate`. Do NOT use `supabase db push` or the Supabase MCP `apply_migration` on it: Supabase's own history lists only the first 58 and would disagree with the runner's table.
- Security advisor (read-only): 337 tables have RLS on with no policy (INFO; direct browser access is denied, the server uses the service role), 7 `private.*` functions have a mutable search_path, Auth OTP length is under 8 digits, and leaked-password protection is off. The last two are dashboard settings for the owner.
- Still to do: deploy (needs the owner's yes; CI must be green on the latest commit first), reset the live DB password (it was pasted into a chat), rotate the secrets that were also pasted.

## 2027-01-01: API sweep after the live migration, and the screen sweep tool
- API sweep on the LOCAL stack as the local second principal: 473 parameter-free GET endpoints. 371 returned 200, 46 returned 400 (a required query value was not sent, expected), 38 returned 403 and 10 returned 404. No endpoint returned a 5xx caused by the code. Four returned 503 `storage_unconfigured` (`/documents`, `/documents/audit`, `/documents/report`, `/site/assets`) because the local stack has no private storage: documents and site media cannot be tested locally until a local storage bucket is set up.
- The 403s are by design: helpdesk, compliance, IT assets, safeguarding and student support grant capability through an assigned duty (`hdk_duties` and the like), and the database comment says being a principal adds nothing by itself. A principal must assign duties first. The parent, student and teacher routes 403 for a principal account.
- 404s: `cafeteria/dashboard` and `cafeteria/items` return 404 when no `facility_id` is sent (the other cafeteria routes return 400). Small inconsistency, not fixed. `push/key` 404 means no push keys locally. `alumni/me` and `hr/me` 404 because the principal has no alumni or staff record.
- New tool: `npm run qa:ui-sweep` (`scripts/qa/ui-sweep.mjs`). Opens every screen a principal can reach at desktop and phone width, with no clicks, and reports crashes, console and CSP errors, failing API calls, raw `undefined` or `NaN`, raw ids, sideways scroll and stuck "Loading". It refuses any address that is not localhost. Needs `QA_EMAIL` and `QA_PASSWORD` for the local principal. Output goes to `qa-artifacts/ui-sweep/`.

## 2027-01-01: screen sweep (desktop) and the alumni contract fix (branch `audit/senior-review`, nothing deployed)
- Walked every `/admin` and `/dashboard` page a principal can reach in the built-in browser (local stack). Clean pages: no crash, overflow, `undefined`/`NaN`, or stuck loading. The remaining 403s are duty-gated modules (IT assets incidents and software, helpdesk, compliance) and by design.
- **Alumni (M33) was broken from the browser**: the page code and the strict server schemas had drifted apart. Directory sent `sort` (400); pledges, contributions and documents lists sent no campaign or record id (400); campaign create sent `purpose`; group create lacked `code`; volunteer create sent `event_date`/`slots`; privacy sent `show_email`/`show_phone`; mentorship, donors and audit read rows under names the server does not use. Fixed in one place: `app/admin/(console)/alumni/_lib/api.ts` now translates each call to the server contract and reshapes each row (`normalize*` exports). Controls with no server field were removed (directory sort, profile bio, mentoring availability note, audit entity filter, dashboard passing-year filter). The campaign form now asks for purpose, use of funds and both dates (all required by the server).
- New `tests/unit/alumni-client-contract.test.ts` runs every client call against the same Zod schemas the routes use, so the drift cannot return unnoticed. Not re-checked in the browser yet (the local app needs the new commits: pull `audit/senior-review` and restart).
- Raw ids removed: alumni reports and audit trail; multicampus campus list, change requests; multicampus reports no longer print JSON (tables with rupees and percentages).
- Personal attendance calendar shows a clear message when the account is neither a guardian nor a student.
- Still open: curriculum planner silently shows nothing for lesson plans and timetable when the account lacks the teacher permission (by design, could use a notice); cafeteria `dashboard`/`items` 404 without `facility_id`; remaining sweep (public pages, `/portal/*`), phone-width pass, button-level tests in the UI; CI has not run on the recent commits (run it before any merge to `main`).

- 2027-01-01 (later): the desktop screen sweep finished (all 277 pages: public, `/portal/*`, dashboard). One real crash found and fixed: `/portal/extended-day` (parent portal) threw `pickups.filter is not a function` because the server answers `{authorisations, m4_guardians}` and `person_phone`, while the client expected a bare array with `phone`. The same bug broke the admin Authorised Pickups screen and the check-out dialog. `extApi.listPickups` now unwraps and maps (`normalizePickups`, test `extended-day-pickups-contract`). The other extended-day lists return arrays (checked against the SQL).
- Phone width (375px) on 12 key screens: one overflow, `/dashboard/fees` (invoice filter tabs sat beside the card title and pushed the page 44px wide). Fixed in the shared `Card` header (wraps) and `FilterTabs` (scrolls inside its own width), so every admin page with tabs benefits. Not yet seen on screen: the running local app was not updated with these commits.
- Expected, not bugs: parent, student and teacher home pages give 403/404 for the principal account (no guardian, student or teacher record); documents and site media give 503 locally (no private storage); `/portal/principal/documents/print` 404s without its query parameters; there is no `/dashboard/library` index (the library lives under the principal portal).
- To see the newest fixes on screen: pull `audit/senior-review` (latest `c818e06`) into the local QA clone and restart. Then re-check alumni (directory, donors, documents, mentorship, campaigns, reports), multicampus reports, fees at phone width, and the extended-day parent portal.
- 2027-01-01 (button-level pass, principal, local stack): real forms driven in the browser pane and confirmed on screen: Events (create, approve, open registration; Mark Completed stays disabled until the end date; required fields block an empty submit), Hostel (create hostel), Library (add book with 3 copies, search, book detail with copies and accession numbers, issue to a student, return with condition), Inventory (add item with opening stock).
- Fixed from that pass: (1) a duplicate code (hostel, and any unique or linked-record rule) came back as the bare word "conflict"; `errorResponse` now adds a fixed plain sentence for database codes 23505 and 23503 ("That already exists. Change the code or name and try again." / "linked to other records"), never database text (tests `error-plain-messages`, `multicampus-http`). (2) "Class Class 8": the data already holds "Class 8" while screens added "Class " in front; one helper `lib/text/classLabel.ts` is now used on fees, reception, family, gate, alumni, leads, the visitor page and library, and the certificate renderer collapses a doubled "Class" so a printed TC never says "Class Class 8".
- Latest commit on `audit/senior-review`: see `git log`. The running QA app must pull it to show (1) and (2). CI not yet run on these commits.

## 2027-01-01 (later): button-level pass 2, cafeteria / transport / communications / certificates (branch `audit/senior-review`, nothing deployed)

Forms driven in the browser pane on the local stack (principal). Found and fixed in code (commits `575b2b2`, `105a7ae`, `a03194f`, `6578f0b`, `71127af`, `9b639c0`); the running app shows them only after pulling the branch and restarting.

- **Certificates (serious, also true on live):** every student certificate request failed with "Student not found in this school". `lib/modules/certificates/sis-data-adapter.ts` selected `students.date_of_birth`; the column is `dob` (checked against the live schema). The error was swallowed, so it looked like a missing student. Fixed, and a DB error now returns 500, not 404. Test: `tests/unit/certificate-student-data.test.ts`.
- **Certificates:** a school with no certificate types had an empty "Certificate type" list and no way to add any. The request drawer now offers "Add standard certificate types" (calls the existing idempotent seed). Bulk failures name the student; "Create 1 request".
- **Cafeteria:** dashboard showed "Request failed (404)" and zero tiles (All-facilities has no server meaning, and the response shape was misread). It now reads one facility (first by default) and shows real alerts. Service windows, meal plans, recipes and variants sent codes/days the database refuses (DB wants lowercase codes; days 1 to 7, Sunday = 7; the forms sent "LUNCH" and day 0, so every meal plan save failed). Forms normalise codes; schemas in `lib/modules/cafeteria/schemas.ts` now match the DB and explain refusals; the meal plan form asks for a service window first.
- **All modules:** DB check-constraint failures (`23514`) now give a plain sentence; a duplicate facility code no longer says "modified by another user".
- **Communications:** "Mark externally approved" on a template failed (400) because empty optional fields were sent as null. Fixed (`lib/comms/approvalBody.ts`), and validation errors are readable.
- **Transport:** fleet spec save works. The vehicle create form lives in the principal portal transport screen (`components/transport-ui`).
- **Verified working:** facility create, counter create, template draft, broadcast composer through preflight (not dispatched), fleet spec save.
- **Not tested:** final broadcast dispatch (would call a provider), certificate approve/generate/issue (needs document storage, not set up locally), maker-checker rule for a creator approving their own certificate.
- Local-only test rows: facility QABTN1, counter CTR1, window qa_lunch, plan qa_plan, template qa_fee_reminder, 17 certificate types seeded.

## 2027-01-01 (later still): exams sub-flows (branch `audit/senior-review`, nothing deployed)

Driven in the browser pane on the local stack (principal). Commits `1216982`, `e9ff685`, `3abfbe6`; the running QA app shows them only after it pulls the branch.

- **Exams, question bank (serious):** "+ Add Question" could not save any question. The form sent `answer: {key}` for single choice, but the database needs `answer: {keys: [...]}` (and `{accepted}`, `{model_answer}`, `{value}` for the other types; short, long and numerical answers were sent as `{text}`). New `exams/_lib/answer.ts` builds the right shape and refuses an empty numerical, short or long answer instead of saving a made-up "Model answer". Server side re-checked for mcq, numerical, short answer and long answer: all save (Q-000001 to Q-000004).
- **Exams, blueprints (serious):** the "Create Blueprint" form always sent a fixed stub (section code "SEC-A", no slots, no total marks, no duration). It saved, but could never be submitted. The form now asks for class, subject, question type, number of questions, marks each and duration (`exams/_lib/blueprint.ts`), and after saving it shows Submit for approval and Approve steps (new `examsApi` calls). Server checks: valid config validates and submits; approving your own blueprint is refused ("an author cannot approve their own blueprint"), which is the intended maker-checker rule, so a second approver is needed.
- **Exams, paper generator:** the raw Schedule UUID box is now a picker of real exam schedules; the blueprint box is no longer a UUID field (it follows the blueprint saved above). There is still no list of older approved blueprints (no list API), so generating from an older blueprint needs the same session.
- **All modules:** Zod 400 responses now carry a readable `message` (first three problems), so screens stop showing a bare `invalid_request` (`validationMessage` in `lib/api/errors.ts`).
- Verified working: exam term create (weightage over 100 and end-before-start are refused with clear text), subject schedule create (pass marks above max refused), venue create.
- **Not tested yet:** a second-principal approval of the blueprint, paper generation end to end (needs approved blueprint and questions that match the slots), evaluation, exam portal, registrations and admit cards, seating plans.
- Small open items: Option A to D inputs in the add-question dialog have no labels (accessibility); cafeteria setup labels are not linked to inputs.
- Local-only test rows: exam term QABT1, a subject schedule, venue QAHALL1, questions Q-000001 to Q-000004, blueprints QABP1 and QABP2.
- **Exams, marks ledger (commits `d882ff7`, `25c1f9d`):** ten buttons on the Marks and Exam Portal screens had no base `ex-btn` class (no padding or radius, looked like bare text), and the marks table had no styles at all (`ex-table` added to `exams.css`). The ledger showed `student_id` prefixes; it now shows the student's name and admission number (loaded for the schedule's class). **A rejected submission was reported as "Submitted N rows"**: the server answers 200 with `status: "rejected"` and an `errors` list; `exams/_lib/submission.ts` now turns that into an error with the student's name. Server checks: marks save, a repeat with the same key is a safe replay, marks above the maximum are rejected, verification works, results readiness answers, and the hand-off to Results refuses with "marks must be finally locked" (intended).
- **Open question for the owner:** the same person who entered marks could verify them (`marks/verification` returned 200 for the submitter). Blueprints refuse self-approval; decide whether marks should too.

## 2027-01-01 (end of day): exams operations, phone width (branch `audit/senior-review`, nothing deployed)

Commits `a24525e` and the one after it. The running QA app shows them only after it pulls the branch.

- **Exam sessions could not be created from any screen** (`examsApi.createSession` had no caller), so halls, seating and invigilators were unreachable for a new term. The Operations > Seating tab now has "Schedule an Exam Session" (subject exam, start, end, batch, type).
- **Admit cards:** every candidate was skipped with "registration is not confirmed" because no screen confirmed registrations. Operations > Registrations now has four steps: Populate, Evaluate, **Confirm Eligible Candidates**, Generate Admit Cards, plus a table of each student's registration and eligibility. New `GET /api/v1/exams/terms/{id}/registrations` (campus-scoped). Messages now report real counts; an all-skipped admit run is shown as a failure, not "generated".
- Server chain verified (old build, direct calls): populate 9, evaluate 9 eligible, confirm 9, admit cards 9 generated, hall allocation, invigilator duty. Seating says "the session has no candidates" until students have subject registrations (clear message, by design).
- Labels: internal "M10" codes replaced by "Results" on the exam screens. Add-question dialog: options A to D are labelled and can no longer save the placeholder text "Option A" when left empty.
- **Phone width (375px):** 31 more pages measured (academics, admissions, fees, finance, hr, students, attendance reports, all exam pages, cafeteria, comms, certificates, transport operations): no horizontal overflow. About 220 other pages were not measured at phone width (an iframe scan is blocked by the app's frame policy; pages must be loaded one by one).
- Still open: cafeteria setup labels not linked to inputs; cafeteria `items` 404 without a facility; analytics UUID; `hr/me` 404 message; duty-gated 403 wording; maker-checker for marks verification (same person can verify own marks).
- **CI note (2027-01-01):** the first completed `Verify branch` run (`004e47b`) failed on one test, `tests/db/multicampus-contract.test.ts > leaves every pre-existing grant exactly as it was`. Cause: the duplicate-permission cleanup (`737c7df`) lowered the principal and super_admin counts from 246 to 242. The permission sets were compared before re-pinning (identical for all 8 roles; only duplicates removed). Fixed in `aece30f`. Typecheck, lint, build and the smoke audit were already green on that run.

## 2027-01-01 (night): marks maker-checker (branch `audit/senior-review`, nothing deployed, migration NOT applied anywhere real)

Owner decision: a person who enters or changes marks must never verify them; only the principal or the exam controller verify; every step is audit-logged; a rejection needs a reason and returns to correction; API bypass attempts are tested.

- **Migration `20270101000540_exams_marks_maker_checker.sql`: PENDING APPROVAL. Not applied to the live project or any other database.** Apply later only with `npm run db:migrate` after the owner says yes. Existing live marks that were entered through the older endpoint have no recorded author: they cannot be verified until re-entered through the marks ledger (fail closed, on purpose).
- Rule in the database: verification is decided only on marks the caller never entered or changed (the history is checked, not only the last entrant, so "A enters, B edits, A verifies" fails). Rejecting needs a reason of 5+ characters and stores who, when and why. A rejected mark cannot be verified until it is corrected, and the correction needs a note (5+ characters); changing an already verified mark needs one too. A direct write that skips the workflow is refused by the trigger. The per-term `marks_dual_control` flag no longer switches the rule off. Moderation deciders may not have entered the mark.
- Who may verify: principal, or office staff with the `exam_controller` designation. Teachers lost `exams:marks_verify` (teacher grant 54 to 53, re-pinned on purpose in `multicampus-contract.test.ts`). **Decision for the owner to confirm:** super_admin is deliberately not a checker (the instruction said only Principal or Exam Controller).
- API: `POST .../marks/verification` (checks the designation, audit-logs denied attempts as `exams.marks.verify_denied`), new `GET .../marks/verification` (review queue with `touched_by_me`, rejection reasons, `can_verify`) and `GET .../marks/history` (append-only trail with names). The older `POST .../marks` endpoint now records the author and refuses to overwrite verified or sent-back marks. Workflow functions that change marks (malpractice penalty, re-evaluation, OMR apply) pass a correction note.
- Screen (Exams > Evaluation): the verification panel shows how many marks wait for the signed-in person, how many they entered themselves, sends only the marks they may decide, asks for a reason when sending back, shows each rejection reason in the marks table, asks the teacher for a correction note when saving sent-back marks, and has an audit trail table. Not yet checked in the browser (the QA app must pull this branch first).
- Tests: new `tests/db/exams-m9-maker-checker.test.ts` (14: entrant blocked, laundering, mixed batch, unknown author, direct-write bypass, role matrix through the service, audit rows, review queue, older endpoint), ledger tests updated, helper message test. Exam/RBAC/security subset: 1163 passed locally on PGlite.
- Still to do before asking for merge approval: CI green on the latest commit, pull into QA and browser-test the whole exam lifecycle, subject-registration step in the UI, phone-width audit of the remaining pages, independent review.
- **Exam lifecycle, subject registration and candidate allocation now have screens** (Exams > Operations). Admit Cards tab: the registrations table shows each student's subject count and a "Change subjects" editor (compulsory subjects stay ticked, optional ones can be ticked, a reason of 5+ characters is recorded, eligibility is checked again; a confirmed registration can lose subjects but not gain them). `GET /api/v1/exams/terms/{id}/registrations` now also returns `class_id` and each student's `subjects`. Seating tab: new "Add Registered Candidates" button (`POST /sessions/{id}/candidates`) puts confirmed, eligible students registered for that subject into the session, with plain reasons for anyone left out; this was the missing step that made seating say "the session has no candidates". Order in the UI: schedule session, register students for subjects (Populate, then Change subjects), evaluate, confirm, admit cards, add candidates to the session, allocate room, generate seating plan, assign invigilators. Not browser-tested yet.

- **Browser check of the operations screen (local QA app, 2027-01-01, commit `4e45c07`, CI green):** Subjects column and "Change subjects" editor render with real registrations (compulsory subject locked, confirmed registration says subjects can only be removed, a too-short reason is refused with a clear message). On the Seating tab "Add Registered Candidates" added 9 candidates, "Allocate Room", "Generate Seating Plan" and "Assign Invigilator Duty" all succeeded. **Not yet browser-tested:** the maker-checker screen (Exams > Evaluation), because migration 540 has not been applied to the local QA database (the verification route answers 500 there until it is). Apply it locally with `npm run db:migrate` from the QA clone (local DB only), then test: enter marks as one user, confirm that user cannot verify, verify as principal, reject with a reason, correct with a note.
- **Independent review of the exam commits (a separate read-only agent, 2027-01-01): no blockers.** Fixed after it: changing the verifier of an already-verified mark is now refused outside the workflow and re-checks the maker-checker rule; a mark that returns to "entered" drops any earlier verifier; a short optional note on Verify is accepted (a rejection still needs 5+ characters); the audit trail keeps the newest 2000 entries instead of the oldest; the verification panel counts marks with no recorded author and says they must be entered again. **Open, owner decides (not fixed):** (1) `service_role` can still insert an already-verified row or delete and re-insert a mark, because many seed and import paths write rows directly; closing it means forcing new rows to "entered" and restricting deletes, which needs those paths reworked first. (2) People who score or moderate marks indirectly (OMR scorer, moderation proposer, re-evaluation and rubric evaluators) are not counted as makers of the mark, so they could verify it. (3) The new marks review and trail routes, like the existing marks read route, do not filter by campus; a campus-limited exam controller can see and verify the whole schedule. (4) The database trusts the caller's id; the principal or exam controller check lives in the service layer. (5) Moderation approval is a side door: it needs only the moderate right, has no fail-closed author check, and denied attempts are not audit-logged.
- **Review items 2 and 5 now fixed (commit after `b6c37e9`).** A person who proposed a moderation adjustment, ingested or scored an OMR batch, resolved a flagged OMR sheet, evaluated a re-evaluation request or evaluated against a rubric counts as a maker of that student's mark and cannot verify it (`private.exam_mark_touched_by`; tests seed the evidence rows with triggers off). Moderation approval or rejection needs the same people as verification (principal, or exam controller), a rejection needs 5+ characters, a mark with no recorded author cannot be moderated, and refused attempts are audit-logged as `exams.moderation.decide_denied`. Test fixture: `verifyMarks` in `tests/db/m9fixture.ts` now verifies as `U.admin2` (a teacher must not verify, and the principals already touch marks in other tests). **Still open, owner decides:** (1) direct `service_role` inserts of already-verified rows / delete and re-insert, (3) campus filtering on the new review and trail routes, (4) the role check lives in the service layer, not the database. The `.pg` concurrency test (real Postgres) only runs in CI.
