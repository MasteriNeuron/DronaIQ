# Module 36: IT Assets & Classroom Devices: Final Report

Branch `feat/m36-it-assets-classroom-devices-claude`, built on the M34 branch (`bd80a4c95d62bec5a6401e45e7a531fc2e633f3b`, verified after `git fetch origin`). Backend only. Gemini Neon builds the screens (section 12). Nothing here is merged, deployed or applied to a hosted database. No pull request was opened. Neon's in-progress M35 branch was neither used nor touched.

## 1. What this module is, and is not

M36 is the school's register of IT equipment and classroom technology after it has been bought: what exists, where it is, who holds it, what state it is in, what was done to it, and what it costs the school to keep it running.

It **is**: an asset registry, a device lifecycle with server-side transitions, assignment and transfer with one active holder per device, classroom and lab technology (profiles and readiness), an IT service desk (faults, repairs, verification), warranty / AMC / vendor performance, software and licence entitlement, device security posture records, physical verification audits, reports, and an audit trail.

It **is not**:
- Procurement, inventory or accounting. M17 owns vendors, purchase orders, the finance asset register (`fixed_assets`) and capitalisation. M36 links to them and becomes authoritative for the device's lifecycle once the device is registered.
- Facilities maintenance. M23 owns buildings, rooms (`fac_locations`) and building faults. M36 uses the M23 room and can reference an M23 facilities request; it has no maintenance engine of its own.
- An MDM, an endpoint agent or a student-monitoring tool. It never collects browsing, usage or activity data.
- A secret store. It never stores a password, unlock code, recovery key, licence key or provider credential (section 7).

## 2. Reuse versus added

| Concern | Owner | How M36 uses it |
|---|---|---|
| Vendors, approved-vendor status | M17 `vendors` | Foreign key `(tenant_id, vendor_id)`; no vendor table here |
| Purchase and capitalisation | M17 `fixed_assets`, `asset_capitalizations` | Optional link `fixed_asset_id` (unique); `itm_asset_from_fixed_v1` registers an IT or audio-visual finance asset once |
| Rooms and locations | M23 `fac_locations` | Foreign key; the room must be active and at the device's campus |
| Facilities requests | M23 `fac_requests` | A ticket may reference one; nothing is duplicated |
| Staff, students | M13 `staff_profiles`, M3 `students` | Assignment targets; a student needs the school setting, a reason and a placement at the device's campus |
| Documents | M25 `documents` | Link table only; the parent record is authorised before a link or a list |
| Roles, campus scope | M27 / M28 | `campus_scope_state` for campus coverage; duties are M36's own (section 4), because no M27 role names an IT duty. This mirrors M34. |
| Notices | M18 `private.notify` | Generic in-app notices; queued is not delivered |
| Integrations | M30 `int_connections` | Provider posture and installs reference an active connection (section 11) |

Added: 23 tables (`itm_*`), 107 functions (74 callable through the service, the rest private helpers), 59 route files with 71 handlers, one cron route.

## 3. Tables (all school scoped, row-level security enabled and forced, no client privileges, service role only)

`itm_duties`, `itm_settings`, `itm_assets`, `itm_lifecycle` (append-only), `itm_audit` (append-only), `itm_assignments`, `itm_relocations` (append-only), `itm_inspections` (append-only), `itm_room_profiles`, `itm_readiness` (append-only), `itm_tickets`, `itm_ticket_events` (append-only), `itm_contracts`, `itm_vendor_reviews` (append-only), `itm_software`, `itm_licences`, `itm_installs`, `itm_posture`, `itm_incidents`, `itm_revocations`, `itm_audit_campaigns`, `itm_audit_items`, `itm_documents`.

Migration: `supabase/migrations/20261229000220_it_assets_classroom_devices_m36.sql` (sorts after M34's `20261229000210`; 94 distinct migration versions, 0 problems). No earlier migration was edited.

Database-level guarantees (each also tested):
- One active assignment per device: partial unique index `itm_assign_one_active_uq`.
- Tag unique per school (case-insensitive); serial unique per school and manufacturer (case-insensitive); one device per finance asset; idempotency keys unique.
- A confirmed wipe needs a reference, a person and a time; a disposed device needs a recorded wipe status and a disposal time.
- A repair cannot be verified by its technician; an audit cannot be approved by its creator; classroom readiness must equal the four checks.
- Append-only tables reject update, delete and truncate (error 42501), including from the table owner's session.
- A provider posture row must name a connection; a manual row must not.

## 4. Duties and capabilities (the role and permission matrix)

Only a principal or super admin gives or ends a duty, to active staff only, and nobody can give themselves `it_admin` or `campus_it_admin` (the refusal is audited). A principal, administrator or teacher gains **nothing** from the role itself. A duty is school-wide (no campus) or campus-held; `campus_it_admin` must name a campus. An `external_technician` duty needs an expiry within 90 days and the daily sweep ends it.

| Capability | it_admin | campus_it_admin | asset_manager | technician | classroom_coordinator | department_manager | finance_viewer | auditor | external_technician |
|---|---|---|---|---|---|---|---|---|---|
| See a device in full (serial, history) | yes | own campus | yes | yes | yes | no | no | yes | no |
| See a device in basic form (no serial, no disposal detail) | yes | yes | yes | yes | yes | yes | yes | yes | only assigned tickets |
| Register, edit, transition | yes | own campus | yes | no | no | no | no | no | no |
| Move a device between rooms | yes | own campus | yes | no | yes | no | no | no | no |
| Correct a tag or serial (with reason) | yes | own campus | no | no | no | no | no | no | no |
| Assign / transfer / return | yes | own campus | yes | no | rooms and labs only | no | no | no | no |
| Override a faulty or damaged assignment | yes | own campus | no | no | no | no | no | no | no |
| Request retirement | yes | own campus | yes | no | no | no | no | no | no |
| Approve retirement, dispose | yes (not the requester or retirer) | own campus (same rule) | no | no | no | no | no | no | no |
| Confirm a data wipe at disposal (disposal itself needs the same duty) | yes | own campus | no | no | no | no | no | no | no |
| Inspect | yes | own campus | yes | yes | no | no | no | no | no |
| Work a ticket | yes | own campus | assign and close | assigned tickets | no | no | no | no | assigned tickets, until expiry |
| Verify a repair | yes (not the technician) | same | yes (not the technician) | never their own | no | no | no | no | no |
| Contracts, software, licences | yes | own campus | yes | no | no | no | no | no | no |
| Security posture, incidents, revocation request | yes | own campus | no | yes | no | no | no | read | no |
| Decide a revocation, lift a restriction | yes (not the requester) | own campus | no | no | no | no | no | no | no |
| Run and approve audits | yes | own campus | run | verify | verify (assigned) | verify (assigned) | no | verify | no |
| Reports | yes | own campus | yes | no | no | no | yes (no security section) | yes | no |
| Audit trail | yes | no | no | no | no | no | no | yes | no |

Any staff member (no duty needed) can see the devices assigned to them (without serial number), acknowledge them, report a fault, report a lost or stolen device they can see, and read their own tickets. Parents and students have no access at all (HTTP 403 at the first check; a record they probe is "not found").

Campus isolation is enforced twice: a duty is campus-held, and the person's M28 scope must cover the campus (`campus_scope_state`). A school-wide duty held by someone whose scope is one campus covers that campus only.

## 5. Registry, assignment and lifecycle

- **Types**: desktop, laptop, tablet, chromebook, interactive panel, projector, display, printer, scanner, server, network switch, wifi AP, AV equipment, lab computer, other (with a required label).
- **States**: received, registered, configured, available, assigned, in service, under repair, unavailable, returned, retired, disposed. The transition map is a server-side function; the only way a state changes is through it, and every change appends to `itm_lifecycle`. `assigned`, `returned`, `retired` and `disposed` cannot be set by the generic transition call; each has its own step.
- **Assign**: only an available device; a restricted device is refused (audited); a faulty or damaged device needs an administrator's explicit override with a reason of ten characters or more (audited). Staff assignment resolves M13 profiles; room and lab assignment resolves an M23 room at the device's campus; student assignment needs the school setting `allow_student_assignment` (off by default), a tablet, chromebook or laptop, a reason, and an active placement at the device's campus. Issue condition and accessories are recorded; the holder acknowledges (`self`) or the issuer records it (`recorded_by_issuer`); an acknowledgement is never assumed.
- **Return**: records return condition and updates the device condition; the device becomes `returned`, then `available` by a separate step.
- **Transfer**: closes the old assignment and opens the new one in one transaction, takes the device row lock, needs a reason, and for another campus needs the actor's duty at the target campus as well (otherwise denied and audited). A cross-campus move writes `itm_relocations`.
- **Retirement**: requested by one person, approved by a different IT or campus IT administrator. **Disposal**: a different person again than the retirer, and a wipe status is mandatory: `not_applicable`, `not_confirmed`, or `confirmed`. `confirmed` is only accepted from someone with the security duty and a process reference. The system never claims a secure wipe on its own and never performs one.
- **Corrections**: a tag, serial or manufacturer changes only through `corrections`, by an administrator, with a reason; the old value is in the audit trail. A disposed device cannot be corrected.
- **Optimistic concurrency**: `version` on devices and tickets; a stale `expected_version` returns 409.
- **Idempotency**: registration, assignment, transfer and tickets take keys; the key is serialised with an advisory lock, a replay returns the original (`replayed: true`), and the same key from another person or for another device is 409.

## 6. Classrooms, labs, service desk, warranty

- **Rooms**: `itm_room_profiles` annotate an M23 room (classroom, smart classroom, lab, other) with a configuration note and a network switch or access point at the same campus. Readiness records (display, audio, network, power; `ready` is derived) are append-only. Device relocation between rooms is recorded.
- **Service desk**: kinds fault, support request, repair; numbered `IT-00001`; reporter-visible; assigned to a technician with the right duty; progress open, assigned, diagnosing, awaiting vendor, repaired, verified, closed (or cancelled). Diagnosis takes the device to `under_repair` and starts downtime; it only returns after a different person verifies the repair, which also closes downtime. A ticket can carry a vendor (M17), a vendor reference, a replacement recommendation and an M23 facilities request reference. Vendor ratings are append-only and feed `vendor-performance` (reviews, average rating, repairs, median repair hours).
- **Contracts**: extended warranty, AMC, support; per campus, optional device, an M17 vendor or a provider name, coverage, a contact reference, start and end, reminder lead time. Warranty dates live on the device. `expiring` lists warranties, contracts and licences due in 1 to 365 days.

## 7. Software and licences

Catalogue, licence entitlement (per device, per user, site, subscription, open source), seats, validity, installs, compliance (`compliant`, `expiring`, `over_licensed`, `expired`, `cancelled`). Seats are enforced under a row lock (tested with six racing installs on two seats). A licence stores only `secret_ref`: the **name** of an entry in the school's secret manager (`^[a-z0-9][a-z0-9:/_-]{2,99}$`); a value shaped like a key is refused. The API returns only `has_secret_ref`, never the reference. Text fields everywhere refuse content shaped like a password, unlock code, token or key (22023) without echoing or storing it. **Requirement for go-live**: the school needs a secret manager; M36 only stores the pointer, and there is no vault in this repository for it to call.

## 8. Security posture

Two sources, never merged: `manual` (typed by an IT person, always labelled `manual_unverified`) and `provider` (supplied through an M30 connection, labelled `provider_reported`). `verified_secure` is true only if a provider row exists, is `compliant`, encrypted, protected, and checked in within seven days. A manually registered or manually typed device is never presented as secure. Lost, stolen or compromised reports restrict the device (blocks assignment, transfer and return to service until an administrator lifts it after recovery or closure). A revocation request is a record decided by a different administrator; "actioned" means an administrator states it was done in the vendor system, since DronaIQ cannot revoke anything there. No student activity or browsing data exists in any table.

## 9. Audits, documents, reports

- **Verification audits**: a campaign over a campus (optionally one device type) snapshots expected location and serial for every live device; open; assign verifiers; verify (result `verified`, `missing`, `condition_issue`; the server turns a wrong serial into `serial_mismatch` and a room other than the expected one, or outside the campus, into `location_mismatch`); every discrepancy needs a recorded resolution; submit (all items checked); approve (a different administrator than the creator, all discrepancies resolved); close. An assigned verifier sees and checks only their own items.
- **Documents**: M25 links on devices, contracts, licences and tickets. The parent is authorised for write (link) or read (list) first; the document must be active and in the same school. Only ids come back; the file is served by M25 under M25's own checks.
- **QR and barcode**: the asset tag is the non-secret identifier a label can carry (pattern `^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$`). There is deliberately **no public QR route**; resolving a tag needs a signed-in duty holder. No student or staff data is on a label.
- **Reports**: counts by type, campus, location and lifecycle; assigned versus available; warranty and AMC expiry; repair volume, median turnaround, downtime hours; damaged and restricted; licence utilisation; classroom readiness; audit status; procurement links (finance record, purchase reference only, unlinked); and, for the cleared roles only, a provider compliance summary. Campus and permission filtering is in the query. No serial, secret or personal detail appears.
- **Audit trail**: readable by the IT administrator and auditor only; reading it is itself audited; it holds actions, actors, campus, device and reference ids only, never content.

## 10. Notifications, events and logs

M18 `private.notify` in-app notices only, with generic text and no device, serial, licence or person detail: new request to managers, assignment to the holder, repair complete to the reporter, lost or stolen to IT administrators, contract or licence renewal due (queued once, protected against concurrent sweeps). Queued is not delivered. M29 has no IT-asset action contract, so approvals are M36-owned; no worker, queue or workflow engine was added. No domain events are emitted. Nothing logs content.

## 11. Integrations (status, honestly)

| Module | Status |
|---|---|
| M17 vendors | **Integrated**: foreign keys; vendor performance reads M36's own reviews and tickets |
| M17 finance register | **Integrated (link only)**: `fixed_asset_id`; `itm_asset_from_fixed_v1` registers an IT or AV finance asset once, copying tag, name, serial, warranty and purchase date; the finance record is never altered |
| M17 stock issue, spare parts, accessories | **Gap**: no stock-issue or spare-part contract exists, so stock-to-asset conversion and spare-part references are not built. Accessories are a free list on the assignment. |
| M23 rooms | **Integrated**: `fac_locations`, `fac_requests` reference |
| M25 documents | **Integrated** (link table) |
| M27 / M28 | **Integrated**: campus scope. IT roles are M36 duties (no M27 role fits), mirroring M34. |
| M18 | **Integrated**: in-app notices |
| M29 | **Not integrated**: no contract exists for IT-asset approvals |
| M30 | **Partial and mock-tested only. EXTERNALLY UNVERIFIED.** M30 `int_connections` has no MDM, endpoint or device kind. The service-role functions `itm_posture_ingest_v1` and `itm_install_ingest_v1` accept data only for an **active** M30 connection of the same school and are meant for an M30 sync worker; they are tested with a mock connection of kind `http_api`. No vendor call exists and no real feed has run, so provider-verified posture is unproven end to end. M36 did not build another vault, webhook engine or integration framework. |
| M26 analytics | **Not integrated**: M36 has its own report functions |
| M38 | **Not integrated** (nothing invented) |

## 12. Handover for Gemini Neon (no screens were built)

All routes are under `/api/v1/it-assets/`, JSON, session-authenticated; the school and person come from the session. Every body is strict (an unknown field is 422). Errors: 401 not signed in, 403 forbidden (including every refused maker-checker step, with no reason given), 404 not found or not yours (also the answer for a record you may not see), 409 wrong state, stale `expected_version` or reused idempotency key, 422 invalid, and a duplicate tag or serial is 409. Generate a fresh `idempotency_key` (8 to 100 characters) per user action and reuse it only for a retry.

Routes (the right column is a summary of who the database lets through; always handle 403/404):

| Method | Path | Who the database lets through |
|---|---|---|
| GET | `/api/v1/it-assets/duties` | principal / super admin / IT admin (read) |
| POST | `/api/v1/it-assets/duties` | principal or super admin only |
| GET | `/api/v1/it-assets/duties/me` | any staff |
| DELETE | `/api/v1/it-assets/duties/[id]` | principal or super admin only |
| GET | `/api/v1/it-assets/settings` | any staff |
| PUT | `/api/v1/it-assets/settings` | IT admin (or principal) |
| GET | `/api/v1/it-assets/dashboard` | any staff |
| GET | `/api/v1/it-assets/assets` | duty holder; staff see only own devices |
| POST | `/api/v1/it-assets/assets` | asset manager+ |
| GET | `/api/v1/it-assets/assets/duplicates` | asset manager, auditor, IT admin |
| POST | `/api/v1/it-assets/assets/from-fixed-asset/[id]` | asset manager+ |
| GET | `/api/v1/it-assets/assets/[id]` | duty holder, or the holder of the device (own view) |
| PATCH | `/api/v1/it-assets/assets/[id]` | asset manager+ |
| POST | `/api/v1/it-assets/assets/[id]/corrections` | IT admin / campus IT admin |
| POST | `/api/v1/it-assets/assets/[id]/transition` | asset manager+ |
| GET | `/api/v1/it-assets/assets/[id]/history` | full-view duty |
| POST | `/api/v1/it-assets/assets/[id]/inspections` | asset manager, technician, IT admin |
| POST | `/api/v1/it-assets/assets/[id]/retire-request` | asset manager+ |
| POST | `/api/v1/it-assets/assets/[id]/retire-decision` | IT admin / campus IT admin, never the requester |
| POST | `/api/v1/it-assets/assets/[id]/dispose` | IT admin / campus IT admin, never the retirer |
| POST | `/api/v1/it-assets/assets/[id]/relocate` | asset manager, classroom coordinator |
| POST | `/api/v1/it-assets/assets/[id]/assign` | asset manager+ (coordinator for rooms) |
| POST | `/api/v1/it-assets/assets/[id]/transfer` | asset manager+ and must cover the target campus |
| GET | `/api/v1/it-assets/assets/[id]/posture` | IT admin, technician, auditor |
| PUT | `/api/v1/it-assets/assets/[id]/posture` | IT admin, technician |
| POST | `/api/v1/it-assets/assets/[id]/incidents` | anyone who can see the device |
| POST | `/api/v1/it-assets/assets/[id]/revocations` | IT admin, technician |
| GET | `/api/v1/it-assets/assignments` | full-view duty |
| GET | `/api/v1/it-assets/assignments/mine` | any staff |
| POST | `/api/v1/it-assets/assignments/[id]/return` | asset manager+ (coordinator for rooms) |
| POST | `/api/v1/it-assets/assignments/[id]/acknowledge` | the holder, or the issuer on their behalf |
| GET | `/api/v1/it-assets/rooms` | duty holder |
| PUT | `/api/v1/it-assets/rooms` | coordinator, asset manager, IT admin |
| GET | `/api/v1/it-assets/rooms/[id]` | duty holder |
| POST | `/api/v1/it-assets/rooms/[id]/readiness` | coordinator, technician, asset manager, IT admin |
| GET | `/api/v1/it-assets/tickets` | any staff (own, or by duty) |
| POST | `/api/v1/it-assets/tickets` | any staff who can see the device |
| GET | `/api/v1/it-assets/tickets/[id]` | reporter or duty holder |
| POST | `/api/v1/it-assets/tickets/[id]/assign` | asset manager, IT admin |
| POST | `/api/v1/it-assets/tickets/[id]/progress` | the assigned technician (or manager) |
| POST | `/api/v1/it-assets/tickets/[id]/verify` | manager, never the technician |
| POST | `/api/v1/it-assets/tickets/[id]/close` | manager (reporter may cancel early) |
| POST | `/api/v1/it-assets/tickets/[id]/notes` | reporter or duty holder |
| GET | `/api/v1/it-assets/contracts` | asset manager, IT admin, reporting duties |
| PUT | `/api/v1/it-assets/contracts` | asset manager+ |
| GET | `/api/v1/it-assets/expiring` | duty holder |
| POST | `/api/v1/it-assets/vendors/[id]/reviews` | asset manager+ |
| GET | `/api/v1/it-assets/vendors/[id]/performance` | asset manager, finance viewer, auditor, IT admin |
| GET | `/api/v1/it-assets/software` | software duties |
| PUT | `/api/v1/it-assets/software` | asset manager+ |
| GET | `/api/v1/it-assets/licences` | asset manager, reporting duties |
| PUT | `/api/v1/it-assets/licences` | asset manager+ |
| POST | `/api/v1/it-assets/licences/[id]/installs` | asset manager+ |
| DELETE | `/api/v1/it-assets/installs/[id]` | asset manager+ |
| GET | `/api/v1/it-assets/incidents` | IT admin, technician, auditor |
| POST | `/api/v1/it-assets/incidents/[id]/resolve` | technician (lifting a restriction: IT admin) |
| POST | `/api/v1/it-assets/revocations/[id]/decision` | IT admin, never the requester |
| GET | `/api/v1/it-assets/audits` | audit duties, or an assigned verifier |
| POST | `/api/v1/it-assets/audits` | asset manager+ |
| GET | `/api/v1/it-assets/audits/[id]` | audit duties, reporting, or an assigned verifier |
| POST | `/api/v1/it-assets/audits/[id]/open` | asset manager+ |
| POST | `/api/v1/it-assets/audits/[id]/assign` | asset manager+ |
| POST | `/api/v1/it-assets/audits/[id]/submit` | asset manager+ |
| POST | `/api/v1/it-assets/audits/[id]/approve` | IT admin, never the creator |
| POST | `/api/v1/it-assets/audits/[id]/close` | asset manager+ |
| POST | `/api/v1/it-assets/audit-items/[id]/verify` | assigned verifier or manager |
| POST | `/api/v1/it-assets/audit-items/[id]/resolve` | asset manager+ |
| GET | `/api/v1/it-assets/documents` | duty holder of the parent record |
| POST | `/api/v1/it-assets/documents` | writer of the parent record |
| GET | `/api/v1/it-assets/reports` | asset manager, finance viewer, auditor, IT admin |
| GET | `/api/v1/it-assets/audit-trail` | IT admin, auditor |

**Screens and what each reads**
1. **IT dashboard**: `dashboard` (my devices, my open requests, my duties, open requests, devices visible). Show tiles only for what the person's duties allow (`duties/me`).
2. **Device directory and detail**: `assets` (filters `campus_id`, `type`, `lifecycle`, `location_id`, `q`, `limit`, `offset`), `assets/[id]` (the `your_access` field says `full`, `basic` or `own`; hide serial, disposal and wipe fields unless they are present), `history`, `documents`. Registration and edit forms use the `assets` POST and PATCH shapes; a tag, serial or manufacturer change is a separate "correct" action with a mandatory reason.
3. **Assignments and transfers**: `assets/[id]/assign`, `transfer`, `assignments/[id]/return`, `acknowledge`, `assignments`, `assignments/mine`. Show the accessories list and the issue or return condition. For a 403 on a transfer say "not permitted"; do not guess why.
4. **Classroom and lab register**: `rooms`, `rooms/[id]` (location, profile, devices, latest readiness), readiness checklist form.
5. **Service desk**: `tickets`, `tickets/[id]` (events timeline), create form (device optional only for a support request), technician progress form, verify (a different person), close or cancel.
6. **Warranty and AMC**: `contracts`, `expiring` (warranties, contracts, licences), `vendors/[id]/performance`.
7. **Software and licences**: `software`, `licences` (`compliance`, `seats_in_use`, `has_secret_ref`; never ask the user for a key, only for a secret manager entry name), install and remove forms.
8. **Security and compliance**: `assets/[id]/posture` (render `manual` and `provider` side by side and label manual entries "typed by staff, not verified"; show a "verified" badge only when `verified_secure` is true), incidents, revocation request and decision. Show "no provider data" when `provider` is null.
9. **Audits**: `audits`, `audits/[id]` (summary and items), verify, resolve, submit, approve, close; a verifier sees only their items.
10. **Reports and audit trail**: `reports` (counts; `compliance` is null for roles that may not see it), `audit-trail`.
11. **Roles screen** (principal or super admin): `duties`, assign (external technician needs `expires_at`), end.

UI states to cover: empty lists; 403 and 404 indistinguishable by design; a disposed device is read-only; a restricted device is flagged and refuses assignment; "wipe not confirmed" is a visible state, never a green tick; an acknowledgement pending badge; a draft, open, submitted, approved or closed audit; integration limits: provider posture will be empty until an M30 feed exists.

## 13. Tests and results (all run on this branch)

| Check | Command | Result |
|---|---|---|
| PGlite database and lifecycle (57 tests: duties, registry, duplicates, secrets, isolation, assignment, transfer, restricted devices, lifecycle, retirement and disposal, rooms, tickets, contracts, licences, posture and mock ingest, audits, documents, reports, audit trail, lock-down) | `npx vitest run tests/db/it-assets-m36.test.ts` | PASS 57/57 |
| Unit (identity from session, strict shapes, refusal mapping, no secret fields, route scan, cron 401) | `npx vitest run tests/unit/it-assets-m36.test.ts` | PASS 10/10 |
| Real PostgreSQL 17 concurrency (12 tests: migration replay, lock-down, append-only, duplicate tag and serial races, key races, assignment race, transfer race, retirement race, seat race, ticket numbers, sweep) | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/it-assets-m36-concurrency.pg.test.ts` against a local disposable server | PASS 12/12 |
| Migration guard (463 scoped tables) | `npx vitest run tests/security/migrations-guard.test.ts` | PASS 491/491 |
| Migration versions | `node scripts/check-migration-versions.mjs supabase/migrations` | PASS (94 distinct, 0 problems) |
| TypeScript | `npx tsc --noEmit -p .` | PASS |
| ESLint (new code and tests) | `npx eslint lib/modules/it-assets app/api/v1/it-assets app/api/cron/it-assets tests/unit/it-assets-m36.test.ts tests/db/it-assets-m36.test.ts` | PASS |
| Production build | `npx next build` (temporary Turbopack root, reverted) | PASS |
| Full suite | `npx vitest run` | 3579 passed, 168 skipped, **6 failed**: the 5 known baseline failures (desk-modules-services SLA overdue, hero-studio stylesheet, site-nonce-navigation menu, 2 site-phone-header) plus `financial-intelligence-3b` "flags a large refund", which fails identically on the untouched M34 commit `bd80a4c9` (checked in the M34 worktree), so it is baseline and not an M36 regression. No M36 test fails. The 168 skipped include the real-PG suites that need `LIB_PG_URL` (the M36 one was run separately and passed 12/12) |
| Hosted Supabase, real MDM or vendor, real delivery, secret manager | not run | **EXTERNALLY UNVERIFIED** |

Defects found while writing these tests and fixed: a missing wipe status skipped its own validation (a null comparison, fixed with `coalesce`); the disposal check constraint was hit because the state moved before the wipe record was written (reordered); a refusal that could return after a state change was moved ahead of the change; a school settings table failed the migration guard's primary-key rule (fixed). The sweep is serialised per school with an advisory lock so concurrent runs queue one reminder; the key-race protection is the same advisory-lock pattern as M34.

## 14. Open items before use

1. Hosted migration not applied; run the migration chain on a staging database before enabling.
2. Add the cron line from `docs/DEPLOY_MILESWEB.md` (daily, `15 1 * * *`).
3. Decide the school's secret manager before recording any licence `secret_ref`.
4. M30 needs an endpoint-management connection kind and a sync worker that calls the two ingest functions before provider-verified posture means anything.
5. M17 has no stock-issue or spare-part contract; stock-to-asset conversion is not implemented.
6. Student device assignment is off by default; the school must switch it on and set its own policy.
7. Principal or super admin must give the first `it_admin` duty to someone else (a principal cannot grant it to themselves).
8. Public QR resolution is intentionally absent; any future one must return a device name only.
