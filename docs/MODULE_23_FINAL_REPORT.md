# Module 23: Facilities and Maintenance, final report

Branch `feat/m23-facilities-maintenance-claude`, built on the M22 branch (`6453f64d`). Backend, database, security and integrations only. The screens are built separately (Gemini Neon); no M23 page was written. Not merged, not deployed, the migration has not been applied to any real database. Synthetic data only.

## What was found and what was built

Found (and reused, not rebuilt):

| Need | Where it already lives | How M23 uses it |
| --- | --- | --- |
| Equipment, warranty and AMC dates, condition | M17 `fixed_assets` | Work orders, schedules, inspections, contracts and downtime point at an asset; `facility_asset_list_v1` is a maintenance view of it |
| Maintenance history of an asset | M17 `asset_maintenance_logs` | Completing a work order on an asset writes one row there (preventive or repair, with cost) |
| Stock and issue | M17 `inventory_items`, `inventory_locations`, `inventory_record_movement_at` | A spare-part issue calls the M17 function in the same transaction (`issue`, and `return_to_store` for unused parts) |
| Vendor master | M17 `vendors` | Contractors are M17 vendors; only approved, active vendors can be assigned |
| Expense posting | M12 `post_journal_entry` | An approved cost is posted through it, key `m23:cost:<id>`, so a retry or race books once |
| Notices | M18 `private.notify` | In-app only (see limits) |
| Files | M25 `documents` | Linked as `m25:doc:<uuid>`, checked to exist and be active in the same school |
| Roles, campus scope | M27 memberships, M28 `private.campus_allows_user` | Every read and write is campus-checked; out of scope answers "not found" |
| Medical response | M22 `private.med_notify_staff`, `med_incidents` | An emergency flagged `injury` notifies the campus medical designates; a request may cite `m22:incident:<uuid>` |
| Service desk | M38 `feedback_tickets` | A request may cite `desk_ticket_id`; checked to exist in the school |

Built (genuine gaps): migration `supabase/migrations/20261222000120_facilities_maintenance_m23.sql`.

- 20 tables, all with forced row level security, no client grant, service role select only: `fac_settings`, `fac_teams`, `fac_staff`, `fac_vendor_users`, `fac_locations`, `fac_requests`, `fac_checklists`, `fac_schedules`, `fac_inspections`, `fac_work_orders`, `fac_events` (append-only, also blocks truncate), `fac_compliance`, `fac_parts`, `fac_costs`, `fac_budgets`, `fac_downtime`, `fac_service_contracts`, `fac_service_records`, `fac_documents`, `fac_runs`.
- 60 public `facility_*_v1` functions (service role only) and 38 private helpers. Every public function is `security definer` with an empty search path and revoked from public, anon and authenticated.
- `lib/modules/facilities/{schemas,service,http}.ts` and 53 route files under `app/api/v1/facilities/**`.

Functionality: buildings, floors, rooms and areas with condition; maintenance requests; work orders (create, approve, assign, prioritise, start, hold, resume, complete, close, reopen, cancel); preventive schedules and the scheduler; corrective work; emergency response; technician teams and facility roles; contractor logins and service records; checklists and inspections (failed critical items open a follow-up work order once); equipment, warranty and AMC contracts with expiry reminders; compliance records; spare-part request, approval, issue and return; costs, approvals and posting to the ledger; budgets against actuals; downtime and availability; documents; dashboard, reports and audit history.

## Who can do what (for the screen builders)

The routes only prove the person is signed in to the school (`campus_life:read`, plugin `core.campus_life`). The database decides everything else and the screens should show or hide actions from these rules. A refusal is 403 with no reason; anything outside the person's school or campus is 404.

| Person | May |
| --- | --- |
| Principal, super admin (school-wide) | Everything on the campuses they cover; grant facility roles and contractor logins; set the approval limit and budgets; approve high-impact work orders; review emergencies; approve costs over the limit or over budget; post costs to the ledger |
| Principal limited to one campus | The same, for that campus only |
| Facility manager (`manager`, per campus or all) | Locations, requests, work orders under the limit, assignment, schedules, checklists, inspections, compliance, contracts, parts decisions and issue, costs under the limit, downtime, reports, audit history for the campus |
| Technician | Work assigned to them or to their team (and unassigned approved work on their campus); start, hold, resume, complete; request parts; add labour and other costs; link documents |
| Inspector | Inspections on their campus (start, complete); set a location's condition |
| Contractor (login mapped to an M17 vendor) | Only work orders assigned to that vendor, once approved: see the work, start, hold, resume, complete, add notes, add their own invoice as a vendor cost. No other screen. No costs of others, no requests, locations, dashboards or other vendors. Ending the login ends the access at once |
| Teacher, office staff | Submit requests, declare an emergency or breakdown, follow their own requests and the status of the linked work order |
| Accountant | Read costs, budgets and reports; post an approved cost to the ledger |
| Parent, student | Nothing |

Approval and separation rules: a work order needs a principal's approval when it is safety-critical (or at a safety-critical location), has a vendor, or its estimate is above the school's limit (default ₹10,000), unless a principal raised it. The person who raised a work order, recorded a cost, or approved a cost never approves or posts the same item. A cost over the limit or over its category's budget needs a principal. An emergency starts approved so work is never delayed, and needs a principal's review (by someone other than the declarer) before it can be closed.

## API (all under `/api/v1/facilities`, tenant and person come from the session, never from the request)

Bodies are strict: unknown fields, including `tenant_id` or `actor_id`, are refused with 422. Lists take `limit` (max 500) and `offset`. Work orders, parts, costs, requests, inspections and emergencies take an `idempotency_key` (8 to 100 characters); sending the same key again returns the same record with `replay: true`, and a key used by another person is a 409. Edits to locations and work-order assignment and transitions take an optional `expected_version`; a mismatch is a 409 ("changed by someone else, reload").

| Area | Routes |
| --- | --- |
| Setup | `GET/PUT settings` (`approval_threshold_paise`); `GET/POST staff` (`user_id, role manager/technician/inspector, campus_id?, team_id?, skills?, action grant/revoke`); `GET/POST teams`, `PATCH teams/[id]`; `GET vendors`; `POST vendors/logins` (`vendor_id, user_id, action`) |
| Places | `GET/POST locations`, `GET/PATCH locations/[id]`, `POST locations/[id]/condition` (`good/fair/poor/unsafe`); `GET assets` (filters `campus_id, condition, warranty_expiring_days, q`); `GET/POST contracts`, `PATCH contracts/[id]` |
| Requests | `GET/POST requests` (`category, title, location_id or asset_id, priority?, safety_risk?, desk_ticket_id?, incident_ref?`), `GET requests/[id]`, `POST requests/[id]/decision` (`approve/reject/duplicate`, note), `POST requests/[id]/cancel` |
| Work orders | `GET/POST work-orders` (filters `status, campus_id, priority, kind, location_id, asset_id, mine, open_only`), `GET work-orders/[id]`, `POST .../approval`, `POST .../assignment`, `POST .../transition` (`action start/hold/resume/complete/close/reopen/cancel`, note, `warranty_claim?`), `POST .../notes`, `POST .../emergency-review` |
| Emergency and downtime | `POST emergencies` (`title, location_id or asset_id, impact?, injury?, mark_unsafe?`), `POST downtime`, `POST downtime/[id]/close`, `GET availability` (`from, to, campus_id`) |
| Planning | `GET/POST checklists`, `PATCH checklists/[id]`; `GET/POST schedules`, `PATCH schedules/[id]`, `POST schedules/run`; `GET/POST inspections` (POST schedules one), `GET inspections/[id]`, `POST .../start`, `POST .../complete` (`results[]` of `pass/fail/na` with a note on each fail, one per checklist item) |
| Compliance | `GET/POST compliance`, `PATCH compliance/[id]` |
| Parts | `GET/POST parts` (POST = request: `wo_id, item_id, location_id, quantity`), `POST parts/[id]/decision`, `POST parts/[id]/issue`, `POST parts/[id]/return` (`quantity, idempotency_key`) |
| Money | `GET/POST costs` (`wo_id, kind labour/vendor/other, amount_paise, invoice_ref?, document_ref?`; parts are costed automatically when issued), `POST costs/[id]/decision`, `POST costs/[id]/posting` (`expense_account_id, payable_account_id, entry_date?`); `POST budgets` (`campus_id?, year_label 2026-27, category, amount_paise`), `GET budgets/report` |
| Documents | `POST documents` (`entity_kind, entity_id, document_ref m25:doc:<uuid>, doc_kind?, label?`), `DELETE documents/[id]` |
| Reporting | `GET dashboard` (managers see counts; others see a personal summary), `GET reports` (by category, by vendor, inspections, repeat breakdowns, cost total), `GET audit` (filters `entity_kind, entity_id, actor_user_id, campus_id, from, to`), `POST maintenance` (the daily job) |

Response shape: every call returns the record as JSON (money in paise, dates `YYYY-MM-DD`), lists as `{ limit, offset, items }`. What a record contains depends on the person: a requester sees status fields only; a contractor gets no estimates, approvals, creators or costs of others (only their own invoices as `my_costs`); a manager gets everything. Work orders carry `access` (`full`, `work`, `contractor`, `own`) so a screen knows which buttons to draw. Errors: 403 forbidden, 404 not found (also for another school or campus), 409 conflict (stale version, wrong state, short stock, duplicate), 422 invalid value with a plain reason, 429 rate limited.

## Integrations (existing contracts only)

- M17 stock: `facility_part_issue_v1` calls `inventory_record_movement_at` with `issue`, the work-order number as reference, in the same transaction as the cost; short stock raises 409 and rolls everything back. Unused parts go back with `return_to_store`.
- M17 assets and vendors: assets are referenced, never copied; a completed work order on an asset adds an `asset_maintenance_logs` row; only approved, active vendors can be assigned.
- M12: `facility_cost_post_v1` calls `post_journal_entry` (source `manual`, key `m23:cost:<cost id>`); it needs an open accounting period and two different accounts chosen by the accountant.
- M18: in-app notices for new requests, approvals, assignments, emergencies, reminders. M22: injury emergencies notify medical designates. M25: documents are linked by reference. M27/M28: roles and campus scope. M38: a request may cite a desk ticket.

## Tests (PASS, FAIL, NOT RUN, EXTERNALLY UNVERIFIED)

| Check | Result |
| --- | --- |
| PGlite workflows, `tests/db/facilities-m23.test.ts` (36 tests: the eight workflows, lockdown and privileges, contracts, documents) | PASS |
| Service and route contract, `tests/facilities-service.test.ts` (6) | PASS |
| Real PostgreSQL 17, migration replay and 9 races, `tests/db/facilities-m23-concurrency.pg.test.ts` (10) | PASS |
| Security tests (411; scoped tables now 316) | PASS |
| `tsc --noEmit`, ESLint on the new files | PASS |
| `scripts/check-migration-versions.mjs` (85 versions) | PASS |
| `next build` | PASS (with the two local scratch edits reverted afterwards) |
| Full suite | 7 failures, all outside M23: the 6 earlier baseline failures (`desk-modules-services` SLA, `demo/nalanda-seed`, `hero-studio`, `site-nonce-navigation`, `site-phone-header` twice) and `financial-intelligence-3b` "large refund", which depends on today's date and fails the same way on the M22 branch |
| Browser click-through | NOT RUN (no screens in this task) |
| Real notification delivery (SMS, WhatsApp, phone push) | NOT RUN: M23 only writes in-app notices |
| Hosted Supabase, production data | NOT RUN, no access by design |

The eight workflows: (1) request → approval → work order → assignment → completion; (2) preventive schedule → reminder → inspection → closure; (3) breakdown → emergency → repair → audit; (4) spare-parts request → M17 stock issue → completion; (5) vendor assignment → completion → expense record; (6) campus-specific work orders and restricted contractor access; (7) unauthorized tenant and campus access; (8) concurrent updates and stock use (real PostgreSQL: same-key creation from six connections, parallel numbering, racing assignment at one version, six completions, six requests for three pieces of stock, one part issued six times, one cost posted six times, the scheduler run six times, an emergency declared six times).

## Known limits (stated plainly)

- Notices are in-app only. The daily job (`POST maintenance`) must be called by a scheduler; nothing schedules it yet.
- Facility roles live in `fac_staff`, not in the school role list, because the membership roles have no maintenance role. A contractor still needs a school membership (any non-parent role) to sign in.
- Spare parts: the cost is the stock cost at issue. A cost that is already approved is not changed by a later return; a correction has to be raised.
- Ledger posting uses M12's `manual` source type (its source list is closed); the narration and idempotency key identify the work order.
- Asset condition is M17's data and is not edited from here; location condition is M23's.
- The M4 contact-change screens (`feat/m04-contact-change-frontend-claude`) are still unfinished and unpushed.

## Next module

M24, to be built from its existing implementation rather than rebuilt (see HANDOFF.md).
