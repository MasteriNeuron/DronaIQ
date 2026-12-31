# Module 31: Hostel & Boarding: Final Report

Branch `feat/m31-hostel-boarding-claude`, built on the M30 branch (`884ce24c`, which carries M26 to M30). Backend only; Gemini Neon builds the screens.
Not merged, not deployed, migration not applied to any hosted database. **Nothing was sent to anyone and no provider was contacted:** notices are in-app
rows, the fee link calls M11's own database function, and the M32 and M25 hand-offs are plain database calls. Synthetic data only.

Final commit: see `git log -1` on the branch (the SHA is reported in the hand-over message, because a commit cannot contain its own hash).

## 1. What this module is, and is not

M31 owns **who lives where, and what happens while they live there**: the hostel structure, the allocation lifecycle, leave and pass, roll-call,
restricted incidents, visitors, complaints and the hostel's own audit trail. It does **not** own any of the following.

| Concern | Owner | What M31 does about it |
| --- | --- | --- |
| Students and guardians | M3/M4 | Reads `students`, `guardians`, `student_guardians`. Family access is asked of M4's own rule `private.family_ok` (verified link, custody restriction, category); M31 never re-implements it. |
| Academic year | M5 | An application and a place belong to an `academic_sessions` row. |
| Fees and charges | M11 | Check-in calls M11's `fee_issue_invoice` for the room type's `fee_structure_id`. Idempotent per boarder, structure and session. No second ledger. If M11 refuses (plugin off, bad structure) the place is kept and marked `billing_state = blocked`; a warden retries with `POST /allocations/{id}/bill`. |
| Notices | M18 | `private.notify` (in-app) plus a `hostel.*` domain event M18 can fan out. No notice table, no sender. |
| Medical and welfare | M22 | Nothing is copied. An incident may carry `welfare_ref` (`m22:incident:<uuid>`, the same pattern M23 uses) and `discipline_record_id` as soft links; the link target is checked to exist. |
| Documents | M25 | An application may name supporting `document_ids`; each must be an active document of that student. The No-Dues clearance adapter is now real (see section 7). |
| Identity and permissions | M27 | `tenant_memberships` roles, `private.hst_is_admin` (super admin or principal with no narrowing designation). No new permission and no parallel framework. |
| Campus | M28 | `private.campus_allows_user` / `campus_scope_state` through `private.hst_covers`; a student's campus comes from `student_campus_placements`. |
| Maintenance | M23 | `hst_requests` keeps the hostel-side complaint and may be linked to an `fac_requests` row (checked) and a helpdesk ticket id (soft link; no desk table was found to validate against). M23's role-gated submit is not called. |
| Visitors at the gate | M21 | `hst_visitors.gate_visitor_id` optionally links a `gate_visitors` row (checked). The hostel keeps its own approval because a hostel visit needs a warden's yes. |
| Integrations | M30 | **Not used.** No external provider is needed, so there is no sync handler to register. |
| Cafeteria, mess, POS | M32 | Not built. M31 only exposes `GET /hostels/{id}/mess-roster` (section 8). |

## 2. Reuse versus added

**Reused:** `emit_domain_event`, `private.notify`, `private.family_ok`, `private.campus_allows_user`, `fee_issue_invoice`, `tenantRoute`, `ApiError`, `call`
(RPC seam), `cronAuthorized`, the M30 pattern for service-role-only tables and functions.

**Added:** migration `20261227000180_hostel_boarding_m31.sql` (17 `hst_*` tables, 63 public `hst_*_v1` functions, 21 private helpers, 17 indexes, 4 triggers);
`lib/modules/hostel/` (`schemas`, `service`, `http`); 50 route files with 61 handlers under `app/api/v1/hostel/**`; cron `app/api/cron/hostel`; a real
`createHostelClearanceAdapter` in `lib/modules/certificates/clearance-adapters.ts`; a row in `docs/DEPLOY_MILESWEB.md`.

## 3. Tables (all school scoped, row-level security forced, no client privileges, service role only)

`hst_hostels`, `hst_buildings`, `hst_room_types`, `hst_rooms`, `hst_beds`, `hst_staff`, `hst_applications`, `hst_allocations`, `hst_transfers`, `hst_leaves`,
`hst_rollcalls`, `hst_rollcall_marks`, `hst_incidents`, `hst_incident_students`, `hst_visitors`, `hst_requests`, `hst_events` (append-only audit: update, delete and truncate are refused).

Database guards that hold even if the application is wrong:

* **No double booking:** a partial unique index allows one live (`offered`, `accepted`, `checked_in`) place per bed and session, and another allows one per student and session. Composite foreign keys tie a bed to its room and a room to its hostel, so a place can never point at a bed in another room.
* One open application per student and session; one pending transfer per place; one active duty per person and role per hostel; one roll-call per hostel, date and session.
* A finalized roll-call and its marks cannot be updated or deleted (trigger).
* Phone numbers are `+91` mobile numbers; dates, statuses, severities and lengths are check constraints; leave windows are at most 60 days.

## 4. Roles and capabilities

A person's power comes from **who they are in the school (M27) and which hostel they are assigned to**. `private.hst_can(tenant, actor, hostel, capability)`:

| Capability | Super admin / principal (no designation, inside campus scope) | Warden | Assistant warden | Matron | Security | Mess in-charge |
| --- | --- | --- | --- | --- | --- | --- |
| `manage` (structure, staff, audit) | yes | no | no | no | no | no |
| `decide` (applications, offers, leave, transfers, visitors, check-out, notices) | yes | yes | only with `can_decide` | no | no | no |
| `operate` (check-in, depart/return, roll-call, request visitors) | yes | yes | yes | yes | yes | no |
| `incident` (report, read, update incidents) | yes | yes | yes | yes | no | no |
| `view` (structure, lists, dashboards, mess roster) | yes | yes | yes | yes | yes | yes |

* Admin staff with a designation, accountants, trustees and teachers without a hostel duty have **no** hostel power. Staff assignments end by date or by `DELETE`.
* A campus-scoped principal acts only on hostels of their own campus; a school-wide hostel needs a school-wide administrator.
* **Families:** a parent acts only for a child they are verifiably linked to (M4 `family_ok`, category `basic`; `attendance` for roll-call history); a student acts for themself. They never see another child, staff names beyond what a record needs, visitor phones, or incident details.
* **Maker-checker (the database refuses, and records the attempt as `security.self_decision`):** the person who applied cannot decide the application or make the offer; the person who requested a transfer, a leave or a visit cannot decide it; the reporter of a high or critical incident cannot close it.

## 5. Lifecycle rules

* **Application:** `submitted` to `approved` / `waitlisted` / `rejected`; withdrawable; idempotent by key; priority orders the waitlist (priority, then age). A document must belong to the student.
* **Offer:** needs an approved or waitlisted application and a bed that fits (hostel kind, room gender and class rules, optional room type, campus). The bed row is locked; automatic choice uses `for update skip locked`, so simultaneous offers get different beds. An offer expires after 1 to 720 hours (default 72).
* **Respond:** the family (or a decider) accepts or declines; an expired offer cannot be answered. **Check-in** needs an accepted place whose date has come; repeating it changes nothing. **Check-out** needs a reason, no open leave, and cancels pending leave and visits.
* **Transfer:** requested (destination must be free), decided by someone else; approval closes the old place as `transferred` and opens a new `checked_in` one in the same transaction, moves open leaves with it, and rolls everything back if the bed was taken.
* **Renewal:** an offer on the same bed for a later session, linked by `renewal_of`.
* **Leave:** a guardian or staff member requests; `weekend`, `home` and `medical` need a guardian's consent before approval (the student cannot consent); a decider approves; security or the warden records departure (from 2 hours before the start) and return. Overlapping leaves are refused. The sweep marks a boarder `overdue` after the hostel's grace period (default 60 minutes) and `missing` after the missing-after period (default 6 hours), telling the warden and guardians once each and emitting `hostel.leave.overdue` / `hostel.leave.missing`.
* **Roll-call:** opening lists every checked-in boarder; those on departed leave are `on_leave` automatically; finalizing needs every boarder marked, tells guardians and the warden about unexplained absences, and freezes the roll-call.
* **Visitors:** requested by a family member or staff, matched against the guardian's phone (`guardian_match`), approved by someone else, checked in only near the expected time for a current boarder, checked out. Lists show a masked phone.

## 6. API (`/api/v1/hostel/**`)

Every route is wrapped in `tenantRoute(["notifications:read", "portal:read"], "core.rbac", ...)`: a signed-in member of the school. That is the door, not the authority; the database then checks role, hostel duty, campus and family link. The school and person come only from the session. Bodies are strict zod objects (unknown fields refused). Errors use the shared mapping: 404 not found or not yours, 403 not allowed or a refused decision, 409 conflict (including "no bed is free"), 422 invalid.

| Area | Routes |
| --- | --- |
| Structure | `GET/POST /hostels`, `GET/PATCH /hostels/{id}`, `GET /hostels/{id}/structure`, `POST /hostels/{id}/buildings`, `POST /hostels/{id}/rooms`, `GET/POST /room-types`, `POST /rooms/{id}/beds`, `PATCH /beds/{id}`, `GET/POST /hostels/{id}/staff`, `DELETE /staff/{id}` |
| Applications | `GET/POST /applications`, `POST /applications/{id}/decision` (`approve`/`waitlist`/`reject`), `/withdraw`, `/offer` |
| Allocation | `GET /allocations`, `POST /allocations/{id}/respond`, `/check-in`, `/check-out`, `/cancel`, `/renew`, `/bill`, `/transfer`; `POST /transfers/{id}/decision`; `GET /hostels/{id}/transfers`; `GET /students/{id}/history`; `GET /students/{id}/overview` (family view) |
| Leave | `GET/POST /leaves`, `POST /leaves/{id}/consent`, `/decision`, `/depart`, `/return`, `/cancel` |
| Roll-call | `GET/POST /hostels/{id}/rollcalls`, `GET /rollcalls/{id}`, `POST /rollcalls/{id}/marks`, `/finalize` |
| Incidents | `GET/POST /hostels/{id}/incidents`, `GET/PATCH /incidents/{id}` |
| Visitors | `GET/POST /visitors`, `POST /visitors/{id}/decision`, `/in`, `/out` |
| Requests, notices | `GET/POST /requests`, `POST /requests/{id}/link`, `/resolve`, `POST /hostels/{id}/notices` |
| Reports | `GET /dashboard`, `GET /reports/{occupancy,allocations,leaves,attendance,incidents,visitors}`, `GET /audit` |
| Other modules | `GET /hostels/{id}/mess-roster?on=` (M32) |
| Cron | `GET /api/cron/hostel` (bearer `CRON_SECRET`, every 10 minutes) |

Request and response shapes are the zod objects in `lib/modules/hostel/schemas.ts` and the JSON the `hst_*_v1` functions return (ids, statuses, dates; never `tenant_id`, never a secret).

## 7. Contracts with other modules

| Module | Contract | Status |
| --- | --- | --- |
| M3/M4 | Reads students, guardians and the verified link through `family_ok`. | Real, tested. |
| M5 | `academic_sessions` for applications, places and renewal. | Real, tested. |
| M11 | `fee_issue_invoice` on check-in; `student_invoices` read by the clearance. | Real, tested with a fee structure. The plugin-disabled path (`blocked`) is covered by the failure branch, not by a separate disabled-plugin test. |
| M18 | `private.notify` plus `hostel.*` domain events. Delivery beyond in-app is M18's. | In-app real; email/SMS/WhatsApp EXTERNALLY UNVERIFIED. |
| M22 | `welfare_ref` and `discipline_record_id` soft links. | Real link check; no medical data stored or read. |
| M23 | `fac_request_id` checked; `desk_ticket_id` unchecked (no desk table to check). | Partly: see gaps. |
| M25 | `hst_clearance_v1` and `createHostelClearanceAdapter`, now the default hostel adapter: never boarded is `not_applicable`; a live place, open leave, blocked charge or unpaid hostel invoice is `pending`; the hostel being unreachable is `pending` (manual), never an invented approval. The fallback `createPendingHostelClearanceAdapter` is kept and its test is unchanged. | Real, tested through mocks and the database. |
| M27/M28 | Roles, designations and campus scope. | Real, tested. |
| M30 | Not used (no external provider). | n/a |
| M32 | `hst_mess_roster_v1`: student id, name, class, room and `away` for checked-in boarders on a date. No medical, dietary or disciplinary data. M32 must ask M22 under its own rules for dietary needs. | Contract only; M32 does not exist yet. |

## 8. Tests and results

| Check | Command | Result |
| --- | --- | --- |
| Database behaviour on the real migrations (PGlite) | `npx vitest run tests/db/hostel-m31.test.ts` | PASS, 33 tests |
| Service, schemas, route guards, clearance adapter (mocks) | `npx vitest run tests/unit/hostel-m31.test.ts` | PASS, 10 tests |
| Real PostgreSQL 17 with separate connections | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/hostel-m31-concurrency.pg.test.ts` | PASS, 9 tests, three runs (a disposable local server I started and stopped; the user's own PostgreSQL was not touched) |
| Security guards (374 scoped tables) | `npx vitest run tests/security` | PASS, 433 tests |
| Types | `npx tsc --noEmit -p .` | PASS |
| Lint | `npx eslint` on every changed path | PASS |
| Migration versions | `node scripts/check-migration-versions.mjs supabase/migrations` | PASS, 90 versions |
| Production build | `npx next build` (with the temporary workspace-root setting for this worktree, reverted) | PASS |
| Full suite | `npx vitest run` | 3247 passed, 133 skipped, **5 failed: the same 5 that fail on the base**: `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, 2 in `site-phone-header`. Not caused by M31. |

What the tests cover: structure and campus scope; roles and staff duty; family and student boundaries (a stranger, another child's parent and another school are all refused); maker-checker on applications, offers, transfers, leave, visits and incidents; consent; offers, expiry and check-in; billing; transfers; check-out; renewal; leave through departure, overdue, missing and return; roll-call and its freeze; restricted incidents; visitor masking; requests; notices; reports scoped to what a person may see; the M32 and M25 hand-offs; append-only audit that holds no private text; id-only events; tables private to the service role.
Races on real PostgreSQL: six people racing for one bed (one winner); five automatic offers (five different beds); eight simultaneous check-ins (one check-in, one event); four simultaneous transfer decisions (one completes); two boarders asking for one bed (one moves, the other stays); simultaneous approve and reject of one leave (one stands); eight roll-call openings (one roll-call); three simultaneous sweeps (one overdue notice).

## 9. Known gaps and hosted limits (nothing here is hidden)

* **Hosted database:** the migration has never run on hosted Supabase. EXTERNALLY UNVERIFIED. The cron row in `docs/DEPLOY_MILESWEB.md` must be added on the server.
* **Browser:** no screen exists; nothing was verified in a browser.
* **Real delivery:** only in-app notices are created. Whether M18 sends email, SMS, WhatsApp or push for `hostel.*` events is M18's configuration and was not tested here.
* **Plugin gate:** hostel has no plugin key of its own; the routes are gated by `core.rbac` and the database. Selling hostel as a separately switchable module needs a plugin entry (a product decision). The marketing catalogue still says hostel is planned; it was not changed.
* **Helpdesk link:** `desk_ticket_id` is a soft link; the helpdesk table could not be identified, so its existence is not checked.
* **No-Dues change:** the M25 default hostel adapter now reads real data; for a student who never boarded it returns `not_applicable` instead of the old always-pending. This is the integration M25 reserved for M31, but it changes issuance for those students.
* **Waitlist promotion is manual:** a decider offers a waitlisted application (the list is ordered); there is no automatic promotion when a bed frees up. This keeps a human in every allocation.
* **Guardian consent by phone** is not modelled: consent is a verified guardian's own tap.
* **Fee refunds on check-out** are not created; M11 owns refunds.
* **Medical:** a boarder in the medical room is a roll-call status only; the clinical record stays in M22.
* **Rooms by class group:** rooms may restrict by exact `class_label` strings; there is no class-range rule.
* **Tenant-wide parent notice** is per hostel; there is no cross-hostel broadcast (use M18).

## 10. Frontend screens and data contracts for Gemini Neon

All calls are `fetch` to the routes above with the session cookie; the JSON is what each route returns. A `403` with a message such as `self_decision` means "someone else must decide this"; a `404` can mean "not yours". Never send `tenant_id` or a user id.

| Screen | Roles | Data |
| --- | --- | --- |
| Hostel list and dashboard | Admin, warden, staff | `GET /dashboard` (per hostel: occupancy, waiting counts, on leave, overdue, missing, visitors inside, open requests, `open_incidents` only if allowed, `billing_blocked`). |
| Structure editor | Admin | `GET /hostels/{id}/structure` (rooms, beds, who is in each), `POST` buildings, rooms, `POST /rooms/{id}/beds`, `PATCH /beds/{id}`, `GET/POST /room-types`, staff routes. Use `hostel.version` as `expected_version` when editing. |
| Applications and waitlist | Warden, admin | `GET /applications?status=` (ordered; `waitlist_position`), decision, offer (optional `bed_id`). |
| Allocation board and check-in | Warden, security | `GET /allocations?hostel_id=`, check-in, check-out, cancel, renew, transfer, `bill`. |
| Family: my child's hostel | Parent, student | `GET /students/{id}/overview` (allocation, open leaves, recent roll-call, flagged incident summaries), `POST /allocations/{id}/respond`, apply, leave request and consent, visitor request, complaint. |
| Leave desk | Warden, security | `GET /leaves?hostel_id=&status=`; decision, depart, return. Show `overdue` and `missing` prominently. |
| Roll-call | Warden, matron, security | `POST /hostels/{id}/rollcalls`, `GET /rollcalls/{id}`, `POST .../marks`, `.../finalize`. |
| Incidents | Admin, warden, matron | List shows summaries only; detail (`GET /incidents/{id}`) shows restricted text and is audited as read. |
| Visitors | Security, warden | `GET /visitors?hostel_id=` (masked phone, `guardian_match`), decision, in, out. |
| Requests and notices | Warden, family | `GET/POST /requests`, link, resolve; `POST /hostels/{id}/notices`. |
| Reports and audit | Admin | `GET /reports/{kind}?from=&to=&hostel_id=`, `GET /audit`. |
