# Module 24 — Events & Activities: completion report and API handoff

Branch `feat/m24-events-activities-claude`, built on `feat/m24-events-activities-copilot` (`089935bd`). Not merged, not deployed, no migration applied to any real database.
This report replaces nothing: `MODULE_24_EVENTS_ACTIVITIES_FINAL_REPORT.md` is the earlier backend report and still stands for what it covers.

## 1. What was already there, and what was missing

The earlier backend gave events, approvals, registrations, capacity and waitlist, guardian consent, fee requests, check-in, awards, certificates, a report, analytics and
M18 notification routing. Inspecting it against the Module 24 brief found these gaps, all closed in the new migration `20261222000130_events_completion_m24.sql`
(the earlier migration `…047` is untouched):

| Gap found | What was done |
|---|---|
| **The events service crashed on load.** `patchEventSchema` used `.omit()` on a schema with refinements, which zod 4.6.7 rejects; no test imported it. Separately, a partial update would have re-applied the create defaults and silently reset fields. | Schemas rebuilt (`lib/modules/activities/schemas.ts`): defaults only on create, refinements applied last. Covered by a unit test that imports the module. |
| No campus on an event; no campus check anywhere (M28). | `school_events.campus_id`, enforced on create, update, read, list, registration (a child placed at another campus is refused), reminders, analytics, audit list. |
| Any teacher could edit or cancel any event; every approved event was visible to every parent and student. | Teachers manage only events they created, organize or coordinate. `visibility` (`school` / `eligible` / `staff`): families see an event only when approved, not cancelled/draft, at their child's campus and, for `eligible`, the child is eligible. |
| An edit always reset the event to "planned, unapproved", closing registration for good and telling nobody. | Cosmetic edits keep approval and registration. Changes to date, time, venue, fee, capacity, eligibility, campus, visibility or title send the event back for approval; registration is paused and **resumes at approval**; registrants are kept; registrants are notified (`activities.event.rescheduled`); confirmed resources go back to review. Edits carry `expected_version` (stale edit → 409). |
| No reminders. | `event_reminders` ledger (one per registration per reminder day), per-event `reminder_days` (0,1,2,3,5,7,14,30; default the day before), `activities.event.reminder` through the existing M18 path, a manager endpoint and the daily cron (`app/api/cron/daily`). A repeat run sends nothing twice. |
| No rooms/equipment/library, no budget. | `event_resources` (room, equipment, library, transport, refreshment, staff support, other) with confirm/reject/release; `event_budget_lines` with planned and actual, submit → principal approval (not by the submitter) → actuals recorded only after approval. |
| No link to facilities, medical or reception. | `event_support_requests` (facilities → M23 maintenance request, medical → M22 notification of designated staff) and `event_guests` (guest list → M21 appointment). |
| Waitlist numbers left gaps after a promotion. | Found by the real-PostgreSQL race test; `private.m24_renumber_waitlist` closes the gaps. |
| History, approvals, roster and report reads had no per-event check; the calendar feed leaked staff-only and other-campus events. | Every read goes through `activities_event_access_v1`; the calendar merge uses `activities_event_list_v1` for a signed-in viewer and school-wide, school-visible events only for the public feed. |
| No event-wide audit list. | `activities_event_audit_list_v1`. |

## 2. Integrations: what is real, what is guarded

The branch base has no M21–M23 or M28 tables, so each integration is reached **at run time** through the other module's own functions and only if installed (`to_regclass` / `to_regprocedure`).
When a module is absent, nothing is claimed delivered: the request is stored with `status: not_delivered` and a plain-language `detail`.

| Module | Used how | Verified |
|---|---|---|
| M3 students, M4 guardians | `students`, `student_guardians`, `guardians` for eligibility, consent, parent recipients, family reads | PGlite + PG17 |
| M5/M6 academics | `student_enrollments` (class/section eligibility), `academic_sessions` | PGlite |
| M16 library | `event_resources.library_book_id` → `library_books` (foreign key; absent book → 404) | PG17 |
| M18 communication | all 22 `activities.event.*` types through `emit_domain_event` and `activities_event_notification_v1`; `rescheduled` and `reminder` are new | PGlite + PG17 (outbox rows asserted; no message was sent) |
| M21 reception | `reception_visit_create_v1` for guests; a blocked visitor, a missing host or a refusal is recorded as `not_delivered` with the reason | PG17 against the real M21 migration |
| M22 medical | `private.med_notify_staff` for medical cover; `delivered` only when at least one designated person was notified | PG17 against the real M22 migration |
| M23 facilities | `fac_locations` (room must be active and at the event's campus; refused when `unsafe`, closed or in `fac_downtime`), `facility_request_submit_v1` | PG17 against the real M23 migration |
| M25 documents/certificates | unchanged earlier adapter (`certificates.ts`) | earlier tests; not re-exercised here |
| M27 identity / permissions | `campus_life:*` permissions via `tenantRoute`; roles from `tenant_memberships` | PGlite + PG17 |
| M28 campuses | `private.campus_allows_user`, `student_campus_placements` | PG17 against the real M28 migration |

Not integrated, because the brief said "where relevant" and nothing in the event workflow needs it: fee collection beyond the existing M11 fee-request adapter; transport.

## 3. Rules the database enforces

- **Roles.** Create/edit/cancel/status: super_admin, principal, admin_staff (any event in their campus), teacher (own events only). Approval: super_admin, principal. Budget approval: super_admin, principal, never the person who submitted it. Resource decisions: super_admin, principal, admin_staff. Reminders and audit list: super_admin, principal, admin_staff.
- **Campus.** A scoped administrator sees and changes only their campuses' events; a school-wide event (no campus) is visible to them but only school-wide administrators may change it. A scoped administrator must choose a campus when creating.
- **Capacity and duplicates.** Capacity and waitlist positions are serialised on the event row; a registration retry with the same key replays; one student is registered once per event.
- **Schedule changes** never lose registrants; cancellation cancels registrations, releases resources and guests, notifies registrants, and is idempotent.
- **Room booking** is exclusive per room and time slot (advisory lock; a race of two bookings confirms exactly one).
- **Audit.** Every change writes `dpdp_audit_logs`; approvals, history and guardian consents are append-only (triggers raise 42501 on update/delete).

## 4. API handoff for the frontend (Gemini Neon)

All routes are under `/api/v1/activities/events`, need an active school membership, and respond with JSON. Errors: `403 forbidden` (role/permission), `404 not_found` (the event does not exist **or the caller may not see it**), `409 conflict` (stale version, wrong state, double booking, duplicate), `409 event_capacity_reached`, `409 guardian_consent_required`, `422 invalid_value` / `event_eligibility_failed`, `503 module_adapter_unavailable`. Every list/read below returns only what the caller may see; the frontend must not filter for security.
Permission strings are the existing `campus_life:*` ones.

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /` `?academic_session_id&status&approval_status&calendar_type&category&campus_id&from&to` | read | Events the caller may see |
| `POST /` | record | Create. New fields: `campus_id`, `visibility` (`school`/`eligible`/`staff`), `reminder_days` |
| `GET /{id}` | read | One event plus `access` (`manage`/`staff`/`family`), `registered`, `waitlisted`, `schedule_version` |
| `PATCH /{id}` | record | Edit. Send `expected_version` from the last read. Response shows `approval_status`; a schedule change returns `pending` |
| `DELETE /{id}` | record | Cancel; body `{reason}` |
| `POST /{id}/approval` | approve | `{decision: approved|rejected, comments}` (comments required to reject) |
| `POST /{id}/status` | record | `registration_open` or `completed` |
| `GET /{id}/participations` | read | Roster for staff; a family sees only their children |
| `POST /{id}/participations` | register/record | Register (idempotency key) or record an award |
| `DELETE /{id}/participations/{pid}` | register | Cancel a registration |
| `POST /{id}/participations/{pid}/check-in` | record | `{present}` |
| `POST /{id}/consents` | register | Guardian consent `{student_id, action}` |
| `POST /{id}/certificates` | manage | Request a certificate (M25) |
| `GET /{id}/report` | manage | Report; `GET /analytics?from&to` school or campus totals |
| `GET /{id}/history` | manage | `{history, approvals}` |
| `GET /{id}/resources` / `POST /{id}/resources` | read / record | List; add or change (`{kind,label,quantity,facility_location_id|library_book_id,note,expected_version}`) |
| `POST /{id}/resources/{rid}` | manage | `{decision: confirm|reject|release, note}`; `replay:true` when already decided; 409 for a booked/unsafe/out-of-service room |
| `GET /{id}/budget` / `POST /{id}/budget` / `PUT /{id}/budget` | read / record / record | Budget with variance; add or change a line (`actual_paise` only after approval); `PUT {action: submit|approve|reject, note}` |
| `POST /{id}/support` / `GET /{id}/support` | record | `{kind: facilities|medical, idempotency_key, note, location_id, category}` → `status: delivered | not_delivered`, `detail`; `GET` returns support requests and guests |
| `POST /{id}/guests` | record | `{full_name, phone, organisation, purpose, idempotency_key}` → `reception_status: created | not_delivered`, `reception_detail` |
| `POST /reminders` | manage | Run reminders now (`{on?}`); the daily cron does this too |
| `GET /audit` `?event_id&actor_id&action&from&to&limit&offset` | manage | Event-wide audit list, campus-aware |

Screens the frontend can now build: event calendar/list with campus filter and visibility badge; event detail with approval state, "schedule changed — awaiting approval" banner and version conflict dialog; registration and waitlist with consent and fee status; check-in sheet; resources (room picker from M23 locations, library item, equipment) with confirm/reject and a "needs review" state after a reschedule; budget table with submit/approve and variance; support and guest panels that show **delivered / not delivered and why**; audit trail.
Display rule: never show "sent" or "booked" for `not_delivered`.

## 5. Verification (this branch)

| Check | Result |
|---|---|
| M24 earlier PGlite workflow tests (8) | **PASS** |
| M24 completion PGlite tests (12: ownership, schedule change, visibility, reminders, resources, budget, support/guests, audit, daily job) | **PASS** |
| Service/route contract and schema tests (8, `tests/unit/events-completion-m24.test.ts`) | **PASS** |
| Real PostgreSQL 17, separate connections (11 tests: replay, lock-down, capacity race, no-waitlist race, idempotent retries, duplicates, cancel-vs-register, check-in, reminders, stale edits, schedule-vs-register, budget approval). Run 5 times after the final change, plus 15 times before it, 0 failures | **PASS** |
| Integrated replay of the M21, M22, M23, M28 and M24 migrations together, plus 5 integration tests (campus isolation, family visibility, room booking incl. race, closed/unsafe/downtime, library, facilities/medical/reception hand-off) | **PASS** |
| Security guards (pinned scoped-table count 194 → 199, revoke/grant on every function) | **PASS** (250) |
| TypeScript `tsc --noEmit` | **PASS** |
| ESLint on changed paths | **PASS** (no warnings) |
| Migration version check across M24, M23 (which carries M21/M22/M28) and M22 | **PASS** (87 versions, 0 collisions) |
| `next build` (with the scratch worktree edits, reverted afterwards) | **PASS**, re-run after the final cron/reminder edit (compiled successfully, no errors) |
| Full suite (`vitest run`) | 1,521 passed, 3 failed, 16 skipped. The 3 failures (`desk-modules-services` SLA, `financial-intelligence-3b` large refund, `nalanda-seed` leave-cluster scanner) **fail identically on the untouched base commit `089935bd`**, run in a temporary worktree and removed |
| Real database / live provider | **EXTERNALLY UNVERIFIED**: nothing was applied to a hosted Supabase; no message, SMS or push was sent; M25 certificate issuing was not re-exercised |

The PostgreSQL and integration files skip unless `LIB_PG_URL` names a local disposable server; the integration file additionally needs `M24_MIG_DIR` (a folder holding the other modules' migrations, copied read-only from their branches). Without those, they report as skipped, not passed.

## 6. Known limits

- The integrated replay used copies of the M21–M23/M28 migrations from the M23 branch; merging order on `main` must keep `20261222000130` after them (it does: it is the highest version).
- `HANDOFF.md` did not exist on this branch; a new one holds only the M24 section. Expect an add/add merge with the other branches' `HANDOFF.md`.
- Reminders are sent by the existing M18 consumer; whether the school's templates for the three new notice types (`reminder`, `rescheduled`, and the existing ones) exist is a configuration question this branch cannot answer.
- Event-wide events (no campus) cannot be created by a campus-scoped administrator by design.
- The earlier reports' note that the PGlite "concurrency" test is single-connection is now covered by the real-PostgreSQL file.
- Per-event reads of the report still check access in the service before the roster query; the report function itself does not take a campus argument.
