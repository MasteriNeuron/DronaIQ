# Module 34: Special Education & Safeguarding: Final Report

Branch `feat/m34-special-education-safeguarding-claude`, built on the M33 branch (`607ed8b9bc6f0ce39ce3bc08811634d552415d69`, which carries M32 `57b7f5b8` and M26 to M33). Backend only; Gemini Neon builds the screens (handover in section 12).
Not merged, not deployed, migration not applied to any hosted database. **Nothing was sent to anyone and no provider was contacted:** notices are in-app notifications through M18 and say only that something needs attention.

Final commit: see `git log -1` on the branch (the SHA is reported in the hand-over message, because a commit cannot contain its own hash).

## 1. What this module is, and is not

M34 owns two separate things that share one migration and nothing else:

* **Student support** (general screens): support profiles, individual support plans with versions, accommodations, referrals between professionals, support meetings, guardian consent and a consented guardian view.
* **Safeguarding** (restricted screens): confidential concern intake and case management with an append-only record, decisions, actions, explicit per-case access, acknowledgement, break-glass, aggregates and audit.

What it deliberately is not:

* **No diagnosis, anywhere.** There is no diagnosis, disability, condition or medical column or request field. Needs are *configurable support categories* chosen by the school (`need_category`). The module never infers a need from anything. A unit test scans the request schemas and a database test scans the columns.
* **No medical record.** M22 is the owner. M34 copies nothing from it. A safeguarding case can carry one opaque `m22_referral_id` pointer; no content crosses. M22 has no safe read interface for this (its safeguarding cases are readable by principals), so none was used.
* **No legal or medical conclusion.** Categories and risk levels are school-configured options; the reason codes on decisions are a fixed list of process reasons ("threshold met", "new information"), not findings.
* **No access from a school role.** A principal, super admin, admin staff member or teacher gets nothing from that role. Everything comes from a **duty** the school gives (`sp_duties`), then from being on this student's team or holding this case.
* **No marks are touched.** An exam accommodation is only a record. M5/M9/M10 have no accommodation contract; none was invented.

## 2. Reuse versus added

| Need | Reused | Added by M34 |
| --- | --- | --- |
| Students, guardians | M3 `students`, M4 `guardians`, `student_guardians`, `private.family_ok(..., 'basic')` for guardian access | Nothing duplicated; no student or guardian copy |
| Roles and campus | M27 membership roles, M28 `campus_scope_state`, `student_campus_placements` | `sp_duties` (the duty model) and `private.sp_can` |
| Notices and events | M18 `private.notify`, `emit_domain_event` | Generic text only; event payload is `{case_id}` only |
| Documents | M25 `public.documents` | `sup_documents`, `sg_documents` link tables, authorised against the parent |
| Medical and welfare | M22 (untouched) | One opaque `m22_referral_id` on a case |
| Workflow engine | M29 has no safeguarding adapter | Decisions are M34-owned (`sg_decisions`) |
| Everything else | Nothing existed | 23 tables, 64 public functions, 42 private helpers |

## 3. Tables (all school scoped, row-level security enabled and forced, no client privileges, service role only)

Shared: `sp_duties`, `sp_options` (configurable categories and risk levels), `sp_audit` (append-only).
Support: `sup_profiles`, `sup_participants`, `sup_plans`, `sup_plan_items`, `sup_progress` (append-only), `sup_accommodations`, `sup_meetings`, `sup_consents` (append-only), `sup_referrals`, `sup_tasks`, `sup_documents`.
Safeguarding: `sg_cases`, `sg_entries` (append-only), `sg_decisions` (append-only), `sg_actions`, `sg_access`, `sg_documents`, `sg_breakglass`, `sg_acks` (append-only), `sg_audit` (append-only).

Migration `20261229000210_special_education_safeguarding_m34.sql`. Foreign keys are composite with the school id; every table has a school-leading index. Append-only is enforced by triggers (update, delete and truncate refused with 42501) as well as by grants that omit update and delete. An approved, superseded or archived plan and its items are frozen by a trigger; only a draft can be edited or its items deleted.

## 4. Duties and capabilities (the role and permission matrix)

Duties are given only by a principal or super admin (no designation), cannot be given to a non-staff user, and **no one can give themselves a safeguarding duty** (audited as `security.self_grant`). Duties may be school-wide or for one campus (M28).

| Duty | What it allows |
| --- | --- |
| `support_coordinator` | All support profiles in their campus scope; approve plans and accommodations (never their own); assign and decide referrals; record consent on a guardian's behalf; support reports; edit need and accommodation categories |
| `special_educator`, `counsellor` | Create profiles; manage only the profiles they are on the team of; request accommodations; draft and submit plans; make referrals |
| `safeguarding_lead` | Every case in their campus scope: triage, assign, escalate, close, reopen, grant and end access, review break-glass, reports, edit concern categories and risk levels |
| `safeguarding_officer` | Only a case assigned to them, or one they were given access to: add entries and corrections, actions, escalate, close a routine case |
| `support_auditor` | Support access history and aggregates. No profile, plan or case content |
| `safeguarding_auditor` | Safeguarding access history (no narrative) and aggregates. No case content unless explicitly granted a reviewer role on that case |
| none (class teacher) | Only if added to a student's team: sees how to teach (strategies, preferences, approved accommodations, plan *instructions*). Never needs, goals, referrals, consent, other adults or any case |
| principal, super admin, admin staff | Give and end duties, edit options. **No access to profiles, plans or cases.** Only break-glass, below |
| parent, student | Raise a concern (receipt only). A guardian records or withdraws consent and sees the consented view for their own child. Nothing else |

The person a concern is about (`subject_user_id`) is excluded from every path, including a lead duty, break-glass, assignment, access grants and alerts. The reporter cannot read, list or act on their own case, and cannot be assigned or granted access to it.

## 5. Support: plans, accommodations, consent

* **Profile**: one open profile per student; edits are versioned (`expected_version` refuses a stale edit with 409); closing needs a reason.
* **Plan lifecycle**: `draft` -> `pending_approval` -> `approved` -> `superseded` or `archived`. A plan needs at least one goal to be submitted. Approval is by a coordinator **other than the author** (the attempt is refused and audited as `security.self_approval`). Approving a revision supersedes the previous approved plan; nothing is overwritten. A new version copies items on request. Progress records are append-only and only against an approved plan.
* **Accommodations**: kinds classroom, material, assistive, communication, timetable, exam, other. Requested, then approved or rejected by someone other than the requester; time-bound (`effective_from`/`effective_to`); the daily sweep expires lapsed ones. A teacher on the team sees only approved, in-effect instructions.
* **Consent** (`sup_consents`, append-only): purposes `plan_participation`, `share_with_teachers`, `assessment_documents`, `progress_updates`. Given by the guardian themselves (checked against M4/M19 family access) or by staff on a guardian's behalf with a written note. Every grant and withdrawal is a new row; the latest wins. **A guardian relationship is never treated as consent:** without `progress_updates` the guardian view shows no goals or progress. The guardian sees only plan items and progress a staff member marked `guardian_visible`, and meetings they were invited to. Never needs, notes, referrals or other adults.
* **Referrals**: any staff member can refer to a special educator, counsellor or coordinator (idempotency key, 8 to 100 characters). Visible only to the referrer, the assignee and coordinators. The referrer cannot decide their own referral. Accepting adds the assignee to the student's team; **a referral grants no access to any safeguarding case or medical record.** Completion carries a handover note and cancels open tasks.
* **Student participation**: the student has no write path in the support module in this release (no student-facing contract existed to reuse); documented as a gap.

## 6. Safeguarding

* **Intake**: any active school member (staff, parent, student) can raise a concern, even with no details (`Details are not yet known.` is recorded). They receive only `{ case_no, received }`. Idempotent per key (a second person reusing a key gets 409; concurrent calls with one key make one case, proved on real PostgreSQL). Case numbers `SG-00001...` are unique per school.
* **Workflow**: `new` -> `triaged` -> `open` -> `escalated` -> `closed`, reopen to `open`. Every step writes an append-only `sg_decisions` row with the user, time and a **fixed reason code**.
* **Triage** sets category, risk level (both configurable, validated against the school's active options), urgency (`routine`/`urgent`/`immediate`) and review date. **Assignment** needs a safeguarding duty for that campus and refuses the subject and the reporter.
* **High-priority closure**: an urgent or immediate case, or a case whose risk level has rank 70 or more, can be closed **only by a lead**, with a reason code and a written note of at least 10 characters. A case with open actions cannot be closed. Nothing closes silently.
* **Record**: `sg_entries` are append-only with provenance (`student`, `guardian`, `staff`, `other_permitted`, `unknown`). A mistake is never edited: a `correction` is a new entry pointing at the original and carrying its author. No free-form "probable cause" or "suspected" fields exist.
* **Access**: lead (their campus scope), assigned officer, and explicit `sg_access` grants (`investigator` writes, `reviewer` reads; optional expiry). The daily sweep ends expired grants. Closing a case ends investigator grants.
* **Acknowledgement**: `sg_acks` records that a person actually opened a case. A notification is not receipt. An urgent concern nobody acknowledged within an hour re-alerts the leads (sweep).
* **Reading**: every read of a case, every list, every document listing and every **refused** read is in `sg_audit`. A refused read and a missing case return the same plain 403.
* **Lists carry no narrative**: no body, no entries, no student name or id, no reporter identity (only `reporter_kind`; the reporter's user id is shown to a lead only inside a full case read).
* **Break-glass** (see section 8).
* **No bulk export or search over case content exists.**

## 7. Notifications, events and logs

Alerts say `A safeguarding matter needs your attention`, `An urgent safeguarding matter needs your attention`, `A safeguarding follow-up is due`, `Open the safeguarding area.` and similar. Support notices are equally generic. Domain events are `safeguarding.submitted|escalated|breakglass` with payload `{case_id}` only. The unit test scans the service source for logging; the database tests assert the notification text and event payloads contain no content. The subject of a concern is never alerted. Delivery of any notice is M18's job; **queued is not delivered**, and acknowledgement is the only receipt M34 records.

## 8. Break-glass (implemented, narrow)

Only a principal or super admin (no designation) may request it, for **one case**, with a written justification of at least 20 characters, for **1 to 4 hours** (a table check refuses more), idempotent. It is **read-only** (every write returns not found), cannot be used by the reporter or the subject, alerts the leads generically, writes `case.breakglass_opened` to the audit, and must be reviewed by a lead **other than the requester**; review ends the access at once. Pending reviews are listed to leads and the safeguarding auditor. A broader, policy-driven break-glass is an M27 enhancement (not built).

## 9. Reports and audit

`GET /safeguarding/reports` and `GET /student-support/reports` return counts only (active profiles and plans, accommodations by kind, referral status and median hours to decision, reviews due, overdue tasks; cases by status and urgency, overdue actions, reviews due, escalated, closed, median hours to triage). **Any group under 5 is shown as `"<5"`** and medians need at least 5 cases. No names, no narratives, no reporter. Viewing a report is itself audited. `GET .../audit` shows who did what and when (no content) to the matching auditor only; viewing it is audited too.

## 10. API

All under `/api/v1/student-support/**` and `/api/v1/safeguarding/**` (52 route files, 64 handlers), each wrapped in `tenantRoute(["notifications:read","portal:read"], "core.rbac", ...)`. That is the door (held by staff, parents and students); the database decides. School and person come from the session, never the body. Strict zod on every body; refusals are plain 403 (`not permitted`), never saying why or whether a case exists.

`student-support`: `duties` (GET, POST), `duties/me`, `duties/[id]` (DELETE), `options` (GET, POST), `profiles` (GET, POST), `profiles/[id]` (GET, PATCH), `profiles/[id]/status`, `profiles/[id]/participants` (PUT), `profiles/[id]/plans` (GET, POST), `profiles/[id]/accommodations` (GET, POST), `profiles/[id]/meetings` (GET, POST), `profiles/[id]/consents` (GET, POST), `plans/[id]` (GET), `plans/[id]/items|submit|decision|archive|progress` (POST), `accommodations/[id]/decision|withdraw`, `students/[id]/guardian-view` (GET), `students/[id]/guardian-consent` (POST), `referrals` (GET, POST), `referrals/[id]/decision|complete|withdraw`, `tasks` (GET, POST), `documents` (GET, POST), `documents/[id]` (DELETE), `reports`, `audit`.
`safeguarding`: `concerns` (POST), `cases` (GET), `cases/[id]` (GET), `cases/[id]/triage|assign|escalate|close|reopen|entries|corrections|actions|access|acknowledge|break-glass` (POST), `cases/[id]/access/[accessId]` (DELETE), `cases/[id]/documents` (GET, POST), `cases/[id]/documents/[linkId]` (DELETE), `break-glass` (GET pending), `break-glass/[id]/review` (POST), `reports`, `audit`.
Cron: `GET /api/cron/student-support` daily (row in `docs/DEPLOY_MILESWEB.md`), secret-protected (401 without it).

Error codes from the database: `P0404` not found or not yours (404), `42501` not allowed (403), `22023` invalid (422), `P0409` wrong state or stale version (409), `23505` duplicate (409), `23514` constraint (422). A `{denied}` result (self-approval, conflict of interest, high-priority close, case read refused) becomes a plain 403.

## 11. Integrations

| Module | Status |
| --- | --- |
| M3 students, M4 guardians, M19 family access | Used (guardian checks use `family_ok(..., 'basic')`) |
| M5/M9/M10 exams and marks | **Gap**: no accommodation contract. Exam accommodations are recorded only; marks and exams are never touched |
| M8 attendance, M7 timetable | Not used; a timetable accommodation is text only |
| M18 notices | Used with generic text; no new worker |
| M20 teacher portal | **Gap**: no verified teacher-of-student contract. Teachers see a student only through an explicit team row |
| M22 medical and welfare | **Gap**: no safe interface. One opaque pointer only. M22's own `wel_cases` safeguarding kind still exists and is readable by principals; M34 supersedes it for case management and the school should stop using that route |
| M25 documents | Used; the parent is authorised before a link is created or listed. The document file itself is served by M25: **its own download check must also honour M34 links** (see open items) |
| M27 identity | Duties are M34-owned (no M27 duty primitive for this). M27 owns logins |
| M28 campus scope | Used |
| M29 workflow | **Gap**: no safeguarding adapter. Decisions are M34-owned |
| M37 compliance | **Gap**: no contract; retention and archival states exist (plan `archived`, profile `closed`, case `closed`) but no automated deletion |

## 12. Handover for Gemini Neon (no screens were built)

Build two separate areas. **Do not put any case data on a teacher, student or parent dashboard.**

**General support area** (routes under `student-support`, shown to people with a duty or on a team; hide a menu entry if `GET duties/me` shows no matching duty, and treat a 404 on a profile as "not on your team"):
* Dashboard: my profiles (`profiles`), my tasks (`tasks`), referrals I can see (`referrals`), reviews due. Coordinator also sees the referral inbox and approvals.
* Profile screen: summary, categories (from `options?kind=need_category`), team (`participants`), plans (`profiles/[id]/plans`), accommodations, meetings, consents, documents.
* **Teacher view** (a participating teacher gets the reduced `GET profiles/[id]` object): show only `teaching_strategies`, `learning_preferences`, `communication_preferences`, `accommodations[]`, `instructions[]`. The reduced object has no needs, goals or people. A 404 means not on the team.
* Plan editor: draft only; after `approved` show read-only and offer "new version" (`POST profiles/[id]/plans` with `copy_current: true`). States: `draft`, `pending_approval`, `approved`, `superseded`, `archived`. Approve button hidden for the author. A 403 on approval means "you wrote this plan".
* Accommodation list with request, approve/reject (not for the requester), withdraw, expiry date.
* Guardian portal: `students/[id]/guardian-view` and `guardian-consent` per purpose. If `progress_updates_consent` is false show only a consent prompt, no goals.
* Never show a diagnosis field; none exists.

**Restricted safeguarding area** (separate navigation, separate layout, shown only if `duties/me` contains a safeguarding duty, or to a user with an active break-glass):
* **Concern intake** is the only screen for everyone (staff, parent, student): a short form (all optional except the key), shows only the returned case number. Generate the idempotency key on the client per form open.
* Case list (`cases`): no narrative by design; show case number, status, urgency, campus, lead, review date, `your_access`, `acknowledged`.
* Case screen (`cases/[id]`): entries timeline with `source` chips and correction links, decisions timeline with reason codes, actions, documents, and (leads only) the access list and `reporter_user_id`. Offer only actions allowed by `your_access`: `lead`, `work`, `read`, `glass`. `glass` is read-only. A 403 anywhere means "not permitted"; never say whether the case exists.
* Triage, assign, escalate, close (note of at least 10 characters), reopen: modal forms with the fixed reason-code lists in `schemas.ts`. A case with open actions will refuse closing with 409.
* Acknowledge button; unacknowledged urgent cases are highlighted.
* Break-glass: request form (1 to 4 hours, 20+ character justification, shows the expiry), a reviewer queue for leads (`break-glass`).
* Reports and audit are separate pages for the matching auditor and leads; show `"<5"` as is.
* Documents open through M25 only after this module returns the link; always re-request the list, never cache ids.

Unsupported (do not build UI for them): student participation in plans, M22 medical linking beyond the pointer, exam-engine accommodations, automatic retention deletion, email/SMS delivery status (an M18 matter).

## 13. Tests and results (all run on this branch)

| Check | Result |
| --- | --- |
| PGlite lifecycle and security (`tests/db/support-safeguarding-m34.test.ts`) | **PASS** 55 tests |
| Unit and route scan (`tests/unit/support-safeguarding-m34.test.ts`) | **PASS** 10 tests |
| Real PostgreSQL 17 concurrency (`tests/db/support-safeguarding-m34-concurrency.pg.test.ts`, `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres`) | **PASS** 10 tests (one found and fixed a real idempotency race: concurrent callers with one key now serialise on an advisory lock instead of hitting a unique violation) |
| Migration guard (`tests/security/migrations-guard.test.ts`) | **PASS** 468 tests; scoped tables 417 -> 440 |
| Migration versions (`node scripts/check-migration-versions.mjs supabase/migrations`) | **PASS** 93 distinct, 0 problems |
| `npx tsc --noEmit` | **PASS** |
| ESLint on the new and changed files | **PASS** |
| `next build` (temporary Turbopack root, reverted afterwards) | **PASS**, all 52 new route files built |
| Full suite (`npx vitest run`) | 3490 passed, 156 skipped, **5 failed, the same 5 that fail on the base**: `desk-modules-services` (complaints SLA overdue), `hero-studio`, `site-nonce-navigation`, 2 x `site-phone-header`. No M34 regression |

**EXTERNALLY UNVERIFIED**: the hosted Supabase database (migration not applied anywhere real), browsers and any screen, real email/SMS/push delivery (M18), the M27 login and role assignment, the M25 file download path, and hosted performance.

## 14. Open items before use

1. Add the cron row on the host. 2. Give duties through `POST /student-support/duties` (a principal does this; nobody has a duty by default). 3. Create the school's own categories and risk levels (`options`); the risk-level `rank` of 70 or more is what makes a case high priority. 4. **M25's document download must call into M34 before serving a file linked to a case or profile** (or the file must be stored only behind these routes); the link list is authorised here, the byte stream is M25's. 5. Stop using M22's `wel_cases` safeguarding route for new cases. 6. Decide a retention rule with M37. 7. A policy-driven emergency access model belongs to M27.
