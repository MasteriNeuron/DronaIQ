# Module 33: Alumni & Advancement: Final Report

Branch `feat/m33-alumni-advancement-claude`, built on the M32 branch (`57b7f5b8b4ff79fc35f3a70efd8dc20c34357985`, which carries M31 `639eb8ab` and M26 to M31). Backend only; Gemini Neon builds the screens.
Not merged, not deployed, migration not applied to any hosted database. **Nothing was sent to anyone, no provider was contacted and no money moved:** announcements are in-app notices, a pledge is a commitment, a contribution is a typed reference that a person confirms. Synthetic data only.

Final commit: see `git log -1` on the branch (the SHA is reported in the hand-over message, because a commit cannot contain its own hash).

## 1. What this module is, and is not

M33 owns the alumni directory and its consent, alumni self-service, groups, mentoring, volunteering, alumni reunions and the *record* of fundraising: campaigns, donors, pledges and contributions. It does **not** own, and does not copy: students (M3), guardians (M4), fees and payments (M11), the ledger (M12), message delivery (M18), events and activities (M24), documents (M25), roles and sign-in (M27), campuses (M28), workflows (M29) or providers (M30).

* **No payment is taken or confirmed by a machine.** M11 has no donation contract and M30 has no donation provider, so none was invented. A *pledge* is a commitment (`pledged` or `cancelled`) and never adds to "received". A *contribution* is `reported` (somebody says they paid, with a bank or cash-book reference), then `verified` or `rejected` by a **different** person holding the finance duty, or later `reversed`. Only `verified` counts as received, and the API says so in plain words next to every figure.
* **No ledger posting.** M12 `journal_entries.source_type` has no donation value; nothing is posted. Documented, not worked around.
* **No tax claim.** No tax-exemption status, statutory receipt, 80G-style wording or compliance claim exists anywhere. Acknowledgement documents carry the line "A thank-you acknowledgement. It is not a payment receipt or a tax document."
* **No card, CVV, UPI handle, bank account or IFSC** is stored. The contribution reference accepts only letters, digits and hyphens (4 to 40), so a card number with spaces is refused; a test checks that no such column exists.
* **No accounts or roles are created.** Linking an existing school login to an alumni profile is a staff action (`link-user`); creating the login and the "alumni" community role is M27's job.

## 2. Reuse versus added

| Need | Reused | Added by M33 |
| --- | --- | --- |
| Alumni profiles | Existing `alumni_profiles` (credentials/alumni desk migration), legacy `/api/v1/alumni` routes and the public feed | New columns (campus, programme, batch, membership status, per-field privacy, source, merge and archive state, version); a unique index per student; the public feed now honours the per-field choices |
| Students | M3 `students.status = 'alumni'`, `left_on`, `erased_at`; `student_campus_placements` | Conversion function that copies only name and last class |
| Roles and campus scope | M27 membership roles, M28 `campus_scope_state` | `private.alu_can` capability model and `alu_staff` duties |
| Notices | M18 `private.notify` and `emit_domain_event` | Announcement function with consent filter and de-duplication |
| Documents | M25 `public.documents` | `alu_documents` link table |
| Events | Nothing usable (see section 8) | `alu_events`, `alu_rsvps` with a soft `m24_event_id` link |
| Everything else | Nothing existed | 19 tables, 81 public functions, 34 private helpers |

## 3. Tables (all school scoped, row-level security enabled and forced, no client privileges, service role only)

`alu_staff`, `alu_attendance`, `alu_consents` (append-only), `alu_requests`, `alu_groups`, `alu_group_members`, `alu_mentoring`, `alu_mentorships`, `alu_mentor_sessions`, `alu_opportunities`, `alu_signups`, `alu_events`, `alu_rsvps`, `alu_campaigns`, `alu_donors`, `alu_pledges`, `alu_contributions`, `alu_documents`, `alu_audit` (append-only). Plus extended `alumni_profiles`.

Migration: `supabase/migrations/20261228000200_alumni_advancement_m33.sql` (92 distinct versions, checked).

Database guards that hold even if the application is wrong:

* One profile per student (`alu_profile_student_uq`); one live staff duty per person, role and campus; one pending verification request per profile; one live mentorship per pair; one donor row per profile; one contribution per bank reference and method within a campaign (unless rejected).
* `approved_by <> created_by` on campaigns; `verified_by <> recorded_by` on contributions; a trigger makes the amount, campaign, donor, reference, method and recorder of a contribution immutable and makes `rejected` and `reversed` final.
* `alu_audit` and `alu_consents` cannot be updated, deleted or truncated, even by the service role (triggers plus revoked privileges).
* Every function is `security definer` with an empty `search_path`, takes the school and the actor first, and is executable by the service role only. A test proves no `alu_*` function is open to `anon` or `authenticated`.

## 4. Roles and capabilities

Capabilities: manage, verify_profile, directory (read contact details), merge, groups, mentoring, volunteer, events, announce, report, export, audit, campaign, approve_campaign, donors (see who gave), contributions (record), verify_money, view.

| Who | Holds |
| --- | --- |
| School administrator (principal or super admin, no designation), within their campus scope | Everything, including manage (assign duties, archive) and verify_money |
| Accountant (school role) | verify_money, donors, contributions, report, view, within campus scope |
| `alumni_admin` (alumni duty) | Everything except manage and verify_money |
| `coordinator` (school-wide, or one campus when a campus is given) | verify_profile, directory, groups, mentoring, volunteer, events, announce, report, view |
| `fundraising` | campaign, donors, contributions, announce, report, view |
| `events` | events, volunteer, view |
| `moderator` | groups, view |
| `auditor` | report, audit, view |
| Parent, student, alumni login | No staff power; self-service only through their own linked profile |

Duties are assigned by an administrator (`POST /staff`); only an active school staff member can receive one, never a parent or student.

Separation of duties (the database refuses, and records a `security.<reason>` audit row):

* A campaign cannot be approved by its creator (`self_approval`).
* A contribution cannot be confirmed by whoever recorded it, nor by the donor's own login (`self_verification`).
* A profile cannot be verified by whoever created it, nor by the person it describes (`self_verification`).
* Group, request and event decisions cannot be made on your own request (`self_decision`).

## 5. Lifecycles

* **Profile**: `pending` to `verified` or `rejected`; membership `active`, `inactive`, `archived`, `merged`. Conversion from a student requires `students.status = 'alumni'` and no erasure; it copies only the name and last class and writes attendance rows from the campus placements; it is idempotent. Manual creation warns about a probable duplicate (409) unless `confirm_not_duplicate`. Merge moves records to the kept profile, nulls contact fields on the merged row and **never** transfers consent.
* **Consent** (`directory`, `communications`, `donor_recognition`): everything starts off; each change adds a history row. Directory consent needs a verified profile. Withdrawal takes effect at once.
* **Request** (`verification`, `profile_change`, `career_update`, `achievement`, `success_story`): `pending` to `approved`, `rejected` or `withdrawn`; a story is only shown after approval **and** an explicit publish.
* **Group**: open or approval-gated joining; staff or group moderators decide; nobody decides their own request.
* **Mentorship** (alumni to alumni only): `requested` to `active`, `declined`, `ended`, `completed`, `expired` (30 days unanswered, by the daily sweep). Contact details are released only if both sides chose to share and the mentorship is active. Student mentees are not supported (safeguarding).
* **Event**: alumni can propose; staff approve (`proposed` to `open` or `declined`); capacity, guests and a waitlist; a cancellation promotes the next person; attendance can be marked from 12 hours before the start.
* **Campaign**: `draft`, `pending_approval`, `approved` (terms frozen), `published`, `closed` or `cancelled` (not allowed once money is reported). Closed automatically after its end date by the sweep.
* **Pledge**: `pledged` or `cancelled`. **Contribution**: `reported`, then `verified` or `rejected`; `verified` can be `reversed` with a reason. A reversal only records that the money came back; any refund happens outside this module.

## 6. API (all under `/api/v1/alumni/...`, all behind `tenantRoute(["notifications:read","portal:read"], "core.rbac")`; the database does the real authorisation)

The legacy routes `GET /alumni`, `PATCH /alumni/[id]` and `POST /alumni/[id]/review` are untouched. New routes use static segments so they never clash with `[id]`.

| Area | Routes |
| --- | --- |
| Duties | `GET,POST /staff`; `DELETE /staff/[id]` |
| Profiles (staff) | `GET,POST /profiles`; `POST /profiles/from-student/[studentId]`; `GET,PATCH /profiles/[id]`; `POST /profiles/[id]/decision`, `/link-user`, `/attendance`, `/merge`, `/archive`, `/restore`; `GET /profiles/[id]/duplicates` |
| Self-service | `GET,PATCH /me`; `PUT /me/privacy`; `GET /me/history`; `POST /me/requests`; `POST /me/requests/[id]/withdraw`; `GET /directory`; `GET /stories` |
| Requests (staff) | `GET /requests`; `POST /requests/[id]/decision` |
| Groups | `GET,POST /groups`; `POST /groups/[id]/join`, `/leave`; `GET,PUT /groups/[id]/members`; `POST /group-members/[id]/decision` |
| Mentoring | `PUT /mentoring/settings`; `GET /mentoring/candidates`; `GET,POST /mentorships`; `GET /mentorships/[id]`; `POST /mentorships/[id]/respond`, `/end`, `/sessions` |
| Volunteering | `GET,POST /opportunities`; `POST,DELETE /opportunities/[id]/signup`; `GET /opportunities/[id]/signups`; `POST /signups/[id]/decision` |
| Reunions and events | `GET,POST /events`; `POST /events/proposals`; `POST /events/[id]/decision`, `/status`, `/attendance`; `POST,DELETE /events/[id]/rsvp`; `GET /events/[id]/rsvps` |
| Fundraising | `GET,POST /campaigns`; `GET /campaigns/[id]`; `POST /campaigns/[id]/submit`, `/decision`, `/publish`, `/close`; `GET,POST /donors`; `PUT /donors/me`; `GET,POST /pledges`; `POST /pledges/[id]/cancel`; `GET,POST /contributions`; `POST /contributions/[id]/decision`, `/reverse` |
| Documents and notices | `GET,POST /documents`; `DELETE /documents/[id]`; `POST /announcements` |
| Insight | `GET /dashboard`; `GET /reports/[kind]`; `GET /exports/[kind]`; `GET /audit` |
| Cron | `GET /api/cron/alumni` (bearer secret; documented in `docs/DEPLOY_MILESWEB.md`) |

Reports: `alumni_by_year`, `alumni_by_campus`, `alumni_by_programme`, `verification`, `groups`, `events`, `volunteering`, `mentoring`, `campaigns`, `campaign_performance`, `donor_participation`, `achievements`. Exports: `alumni`, `contributions`, `pledges` (capped at 5000 rows, audited, anonymous donors masked, contact details only for verified alumni who agreed to be contacted).

Errors: structured `{error, message}`; 403 for a refused separation-of-duties decision, 404 when a record is not yours or not in your campus (never confirming it exists), 409 for conflicts and stale versions, 422 for rule violations, 400 for bad shapes.

## 7. Privacy and governance

* Nothing is published automatically: graduation, employment, city, directory and contact consent are separate switches, all off at the start; the directory shows only verified, consenting alumni, field by field, and never email or phone.
* Mentoring matching needs consent from both sides; candidates never carry contact details.
* Reading a profile's contact details, the donor list, an export, a report and the audit log are each audited.
* Donor recognition is the donor's own choice (`named`, `class_only`, `anonymous`) and every change is in the consent history. Alumni see only what was *received* (never the pledged total) and only people who chose to be named.
* Archive can redact contact details. Export is gated by its own duty; an accountant or auditor cannot export.

## 8. Contracts with other modules, and the gaps

| Module | What M33 does | Gap |
| --- | --- | --- |
| M3 | Converts a student whose status is `alumni`; reads `left_on`, `erased_at`, placements; never changes the student row | None |
| M11 / M12 / M30 | Nothing. No donation, payment or posting contract exists | **Missing**: a donation collection contract (M11), a ledger source type for donations (M12) and a payment provider capability (M30). When they exist, a payment reference can replace the typed reference and `verified` can come from the owner module |
| M18 | `private.notify` (in-app) and `emit_domain_event('alumni.<kind>')` | Alumni with no school login cannot receive in-app notices; email and SMS delivery is M18's, and this module never says "delivered" |
| M24 | None | **M24's registration contract is student-oriented** (and the M24 branch is not in this branch's ancestry). Alumni events and RSVPs live in `alu_events` and `alu_rsvps` with an unchecked `m24_event_id`. An alumni participant contract in M24 would let these be one engine |
| M25 | Links an existing `documents` row (campaign document, approval record, acknowledgement, correspondence, profile document). An acknowledgement only attaches to a verified contribution | Rendering and storing the file is M25's |
| M27 | Capabilities derive from M27 membership roles; `alumni_profiles.user_id` links a login | The "alumni" community role assignment and login creation are M27's job; this module does not invent authentication |
| M28 | Every capability check respects the campus scope; a campus coordinator sees only their campus | None |
| M29 | Not used. Approvals are in M33 (`alu_campaigns`, `alu_requests`, `alu_events`, contribution confirmation) with separation of duties | **Missing**: an M29 adapter for alumni actions |

## 9. Tests (actual commands and results)

| Check | Command | Result |
| --- | --- | --- |
| Migration versions | `node scripts/check-migration-versions.mjs supabase/migrations` | PASS (92 distinct, 0 problems) |
| M33 database and lifecycle (PGlite) | `npx vitest run tests/db/alumni-m33.test.ts` | PASS, 58 tests |
| M33 unit (service, schemas, routes, cron) | `npx vitest run tests/unit/alumni-m33.test.ts` | PASS, 11 tests |
| M33 real PostgreSQL 17 concurrency, 8 connections | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/alumni-m33-concurrency.pg.test.ts` (a disposable local server this session started and stopped) | PASS, 7 tests |
| Security guards (417 scoped tables) | `npx vitest run tests/security` | PASS, 476 tests |
| Type check | `npx tsc --noEmit -p .` | PASS |
| Lint on changed paths | `npx eslint lib/modules/alumni app/api/v1/alumni app/api/cron/alumni tests/...` | PASS |
| Production build | `npx next build` (temporary Turbopack root for the worktree, config restored afterwards) | PASS |
| Full suite | `npx vitest run` | 3402 passed, 146 skipped, **5 failed, all pre-existing on the M32 base** (desk-modules-services SLA overdue, hero-studio, site-nonce-navigation, 2 of site-phone-header). No M33 regression |

What the tests prove: school and campus isolation, no IDOR (a guessed profile, request, group, mentorship, event, campaign, pledge or contribution id is refused or looks absent), no privilege escalation (a student or parent login, a teacher, an alumnus, a moderator or a coordinator cannot reach duties they do not hold), the four separation-of-duties rules, consent history and audit log immutability, privacy filters on the directory, exports, reports and campaign pages, idempotent replays, honest money states, and races (one profile per student, one pledge per key, one decision per contribution, seats never above capacity, one pending verification).

Bugs found and fixed by the tests during the build: a privilege bypass in the group moderator check (a null result slipped past `not`; now `coalesce`d, and the capability helpers are null-safe), a first-pledge race on the donor row (now `insert ... on conflict do nothing` then read), a plpgsql parser limitation in `alu_rsvp_v1`, and a legacy public-directory change that broke an in-memory test (now `neq` filters).

## 10. Known limits and EXTERNALLY UNVERIFIED items

* **EXTERNALLY UNVERIFIED**: the migration has been replayed only on PGlite and on a disposable local PostgreSQL 17, not on Supabase. Nothing was applied to any hosted database.
* **EXTERNALLY UNVERIFIED**: the unique index `alu_profile_student_uq` will fail on a hosted database that already has two `alumni_profiles` rows for one student. Check for duplicates before applying: `select tenant_id, student_id, count(*) from alumni_profiles where student_id is not null group by 1,2 having count(*) > 1`.
* **EXTERNALLY UNVERIFIED**: any email or SMS delivery, any real payment, bank statement matching and any tax or statutory receipt. None exists here by design.
* Real login for alumni, MFA and the "alumni" role assignment are M27's. The portal door permissions (`notifications:read`, `portal:read`) are what an alumni login must hold.
* Student mentees, alumni without logins receiving notices, recurring payment collection, donation receipts and ledger posting are not built because their owning contracts do not exist.
* The legacy public site feed now hides fields a person switched off and archived or merged profiles; the legacy admin routes are unchanged.
* A cron entry (`30 0 * * *`) must be added on the host; the route refuses calls without the bearer secret.

## 11. Frontend handover for Gemini Neon (use only the routes in section 6)

Every route needs a signed-in school member; show the screen only when the data says the person may. Never send a school id, person id or profile id for "me" screens: the server finds the alumnus from the login. Money amounts are paise (integers): show rupees to the user. Dates are `YYYY-MM-DD`; times are ISO strings.

1. **Staff dashboard**: `GET /dashboard` (counts: alumni total, verified, pending verification, open requests, upcoming events, active groups, live campaigns, contributions awaiting confirmation). Optional `campus_id`. A 403 or empty means the person has no report duty: show nothing, not an error.
2. **Directory and profiles (staff)**: `GET /profiles` with `q`, `status`, `passing_year`, `programme`, `campus_id`, `limit`, `offset`; the list has no contact details. `GET /profiles/[id]` shows contact details and is audited: say "Opening this record is logged". Verify with `POST /profiles/[id]/decision {approve, note}`; a 403 `self_verification` means "someone else must verify this". Conversion from a student: `POST /profiles/from-student/[studentId]`. Duplicates: `GET /profiles/[id]/duplicates`, merge with `POST /profiles/[id]/merge {merge_id, reason}` (the path id is the profile to keep). Edits send `expected_version`; a 409 means reload.
3. **Alumni self-service**: `GET /me` (profile, `privacy`), `PATCH /me` (only listed fields; a login must keep an email or phone), `PUT /me/privacy` (each switch alone; everything starts off; explain what each shows), `GET /me/history`. Requests: `POST /me/requests {kind, payload, idempotency_key}`; the payload fields per kind are in the schema (verification: `note`; career: `headline, occupation, organisation, designation, detail`; achievement and story: `title, detail`). Generate the idempotency key once per form open.
4. **Directory (alumni)**: `GET /directory` shows only people who agreed, only the fields they chose; there is no contact button. Empty means "no one has opted in yet" or "your profile is not verified yet" (403): show the verification path.
5. **Groups**: `GET /groups`, `POST /groups/[id]/join` (status `active` or `requested`: show "waiting for approval"), `/leave`, `GET /groups/[id]/members` (members only; 404 for non-members). Staff and moderators decide with `POST /group-members/[id]/decision`.
6. **Mentorship and volunteering**: `PUT /mentoring/settings` (explain consent: matching needs both sides; contact sharing is a second, separate choice), `GET /mentoring/candidates?role=mentor|mentee&topic`, `POST /mentorships`, `/respond`, `/end`, `/sessions`; `GET /mentorships/[id]` includes contact only when both agreed. Volunteering: `GET /opportunities`, `POST /opportunities/[id]/signup`.
7. **Reunions**: `GET /events`, `POST /events/proposals` (alumni propose; staff approve with `/decision`), `POST /events/[id]/rsvp {status, guest_count, guests, idempotency_key}`; the result `going` or `waitlist` is authoritative. Say plainly that registration here is separate from the school's activities module.
8. **Campaigns and donors (alumni)**: `GET /campaigns` and `GET /campaigns/[id]` show goal, received so far (confirmed by finance), the recognition wall and the person's own pledge. Alumni never see the pledged total. `POST /pledges` records a **commitment**: the success message must say "This is a pledge, not a payment." `POST /contributions` records "I have paid" with a bank or cash reference and a method; the state is `reported` and must be labelled "Waiting for confirmation by the school's finance team". Never show "paid" or "received" for `reported`. Never ask for card, CVV or UPI details anywhere. `PUT /donors/me {recognition, display_name}` sets how they are thanked.
9. **Fundraising (staff)**: `POST /campaigns` (draft), `/submit`, `/decision` (another person approves; a 403 `self_approval` means "ask a colleague"), `/publish`, `/close`. `GET /pledges?campaign_id`, `GET /contributions?campaign_id`. Donor names show only when the response includes `donor`; otherwise show "Donor hidden". Finance staff confirm with `POST /contributions/[id]/decision {approve, note}`; a 403 `self_verification` means "someone else must confirm this". Reversal: `/reverse {reason}`; say it only records that the money came back.
10. **Donor privacy**: anonymous donors are shown as "Anonymous" everywhere except the audit log.
11. **Documents**: `POST /documents {ref_type, ref_id, document_id, kind}` links an existing M25 document; an acknowledgement is refused (409) unless the contribution is confirmed; show the returned `disclaimer` beside any acknowledgement and never call it a receipt.
12. **Reports and exports**: `GET /reports/[kind]` with `campus_id`, `from`, `to`; campaign figures return `received_paise`, `pledged_paise` and `reported_unverified_paise` separately: chart them separately and label the basis note returned. `GET /exports/[kind]` returns rows (capped at 5000; check `truncated`). Offer export only when the call succeeds.
13. **Roles to design for**: administrator, accountant, alumni admin, coordinator, campus coordinator, fundraising, events, moderator, auditor, alumnus (verified), alumnus (unverified: can submit a verification request and update their profile only), and anyone else (no access).
14. **UI states to design**: empty, loading, 403 (hide the control), 404 (not found or not yours), 409 (reload and retry), 422 (show the message), consent off, unverified, waitlisted, reported versus verified, reversed, campaign closed, pledge cancelled, queued (announcements say "queued", never "delivered").
15. **Unsupported, do not build**: online card or UPI payment, tax receipts, recurring auto-debit, ledger or finance posting, student mentees, email or SMS sending status.
