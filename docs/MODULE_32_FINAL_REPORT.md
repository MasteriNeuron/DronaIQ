# Module 32: Cafeteria / Mess & POS: Final Report

Branch `feat/m32-cafeteria-mess-pos-claude`, built on the M31 branch (`639eb8ab`, which carries M26 to M31). Backend only; Gemini Neon builds the screens.
Not merged, not deployed, migration not applied to any hosted database. **Nothing was sent to anyone, no provider was contacted and no payment was taken:**
notices are in-app rows, cash and a typed UPI reference are the only payment methods, and the M11, M17, M18, M25 and M31 hand-offs are plain database calls. Synthetic data only.

Final commit: see `git log -1` on the branch (the SHA is reported in the hand-over message, because a commit cannot contain its own hash).

## 1. What this module is, and is not

M32 owns cafeteria operations: facilities, menus, recipes and food production, meal entitlements, cafeteria orders and the point of sale. It does **not** own,
and does not copy: students (M3), guardians (M4), fees and payments (M11), the ledger (M12), stock (M17), message delivery (M18), medical data (M22), documents (M25),
roles (M27), campuses (M28), external providers (M30) or the hostel and its boarders (M31).

* **No payment is taken here.** M11 has no generic point-of-sale payment contract and M30 has no payment provider for this, so none was invented. An order records the *state* of a payment: `cash` (counted into the cashier's shift), `upi_manual` (the cashier types the reference; it is stored as **unverified**) or `student_charge` (a receivable, see section 7). No card number, CVV, UPI credential or provider token has a column, a schema field or a log line.
* **No ledger posting.** M12's `journal_entries.source_type` has no cafeteria value, so `accounting_state` stays `not_posted`. Documented, not worked around.
* **No medical data.** M22 has no safe cafeteria dietary interface, so M32 reads nothing from M22 and infers no restriction. Allergens are item-level declarations by the kitchen with a standing notice that they are not independently verified. A test asserts that no `caf_*` function mentions `med_conditions`, `med_can` or `diagnos`.
* **No second stock ledger.** Ingredients are moved only through M17's `inventory_record_movement_at` (`issue` and `return_to_store`, reference `caf:prod:<id>`).

## 2. Reuse versus added

| Need | Reused | Added by M32 |
| --- | --- | --- |
| Students and guardians | M3, M4 `family_ok` for every family view | Nothing |
| Roles and campus scope | M27 membership, designation; M28 campus rows | `private.caf_can`, `caf_covers`, `caf_student_ok` (capability and scope checks) |
| Stock | M17 `inventory_items`, `inventory_record_movement_at` | Recipes, production and consumption records that point at M17 |
| Fees | M11 `fee_issue_invoice`, `student_invoices` | Meal-plan billing link, charge settlement link |
| Hostel boarders | M31 `hst_mess_roster_v1` conditions (live) | Hostel meal workflow |
| Notices | M18 `private.notify` and `emit_domain_event` | Announcement function with de-duplication |
| Licences and food-safety papers | M25 `documents` | `caf_documents` link table |
| Facilities, menus, recipes, items, plans, enrolments, issues, shifts, orders, refunds, audit | Nothing existed | 24 tables, 71 public functions, 42 private helpers |

## 3. Tables (all school scoped, row-level security forced, no client privileges, service role only)

Structure: `caf_facilities`, `caf_counters`, `caf_windows`, `caf_closures`, `caf_staff`. Catalogue: `caf_categories`, `caf_recipes`, `caf_recipe_lines`, `caf_items`, `caf_variants`, `caf_item_versions` (append-only), `caf_menu_entries`.
Kitchen: `caf_productions`, `caf_consumption`, `caf_waste`. Entitlements: `caf_plans`, `caf_enrollments`, `caf_meal_issues`. POS: `caf_shifts`, `caf_orders`, `caf_order_lines`, `caf_refunds`. Other: `caf_documents`, `caf_events` (append-only audit: update, delete and truncate are refused).

Database guards that hold even if the application is wrong:

* **One meal per person per window per day:** partial unique index `caf_issue_once_uq` on (school, facility, window, service date, subject) for issued entitlement meals.
* **One open shift per counter and one per cashier:** two partial unique indexes.
* **One order per idempotency key; one confirmation key per order; order numbers from a sequence.**
* **Money arithmetic cannot drift:** a check constraint requires `total = subtotal - discount + exclusive tax`; a trigger blocks changing amounts after confirmation; order lines are immutable once the order leaves draft. Money is in integer paise.
* `caf_events` and `caf_item_versions` cannot be updated, deleted or truncated.
* Prices, tax rates, windows, plans and statuses are check constraints; nothing is hard-coded (no GST rate in code).

## 4. Roles and capabilities

`private.caf_can(tenant, actor, facility, capability)`. A person's power comes from **who they are in the school (M27), their campus (M28) and their assignment to the facility**.

| Capability | School / campus admin | Manager, mess manager | Kitchen | Cashier | Inventory operator | Auditor | Accountant (M27 role) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `manage` (facilities, staff) | yes | no | no | no | no | no | no |
| `setup` (counters, windows, closures, plans) | yes | yes | no | no | no | no | no |
| `menu` (items, categories, menus) | yes | yes | no | no | no | no | no |
| `kitchen` (recipes, production, waste) | yes | yes | yes | no | no | no | no |
| `serve` (eligibility, issue meals) | yes | yes | yes | yes | no | no | no |
| `pos` (shifts, orders, payments) | yes | yes | no | yes | no | no | no |
| `approve` (price change, large discount, void, refund decision, exception meal) | yes | yes | no | no | no | no | no |
| `stock` | yes | yes | no | no | yes | no | no |
| `view` | yes | yes | yes | yes | yes | yes | yes |
| `report` | yes | yes | no | no | no | yes | yes |
| `audit` | yes | yes | no | no | no | yes | no |
| `settle` (link a charge to an M11 invoice) | yes | yes | no | no | no | no | yes |

* Administrators are principal or super admin with no designation, inside their campus scope. A school-wide item or recipe (no facility) can be changed only by a school-wide administrator.
* Cafeteria staff are scoped by their facility assignment (by date; ended by `DELETE`). A student can be served only at a facility on the student's campus (or a school-wide facility).
* **Separation of duties, enforced in the database (the attempt comes back as `{denied}`, which the service turns into HTTP 403, and is recorded as a `security.*` audit event):**
  * a cashier's discount above the facility cap (`settings.max_cashier_discount_bps`) is refused unless the actor holds `approve`;
  * a void needs `approve`, not the order's creator, and the shift still open;
  * a refund is requested, then approved by a person who is neither the requester nor the order's creator, then completed; a cash payout needs the actor's own open shift;
  * a shift is reviewed by someone other than its cashier; a price change needs `approve`.
* **Families:** a parent sees a child's meals only through M4's verified link (`GET /students/{id}/meals`). They see no other child, no order amounts of others, no staff data.

## 5. Lifecycle rules

* **Order:** `draft` then `confirmed`, or `cancelled` (draft only) or `voided` (confirmed, by an approver). **Payment status is separate:** `unpaid`, `paid`, `charged`, `refund_pending`, `partially_refunded`, `refunded`. Confirmation, payment, cancellation and refund are separate calls (or `checkout`, which confirms and pays atomically). Every call is idempotent; a replay returns the first result with `replayed: true`.
* **Tax:** per item, inclusive or exclusive, with a configurable rate in basis points and a label. The applied breakdown is stored on the order: `by_rate[]`, `inclusive_included`, `exclusive_added`. Order discounts are spread across lines proportionally; the last line takes the remainder so lines always add up.
* **Prices:** a price change creates a new version in `caf_item_versions` (before and after, who, why). Old orders keep the price they were sold at.
* **Shift:** `open` (counter, opening cash) to `closed` (counted cash). Expected cash is opening plus confirmed cash sales minus completed cash refunds. A variance needs a note; a different person reviews it.
* **Meal issue:** the live check runs at issue time. Refusals are `P0409` with message `not_eligible:<reason>`; reasons: `no_plan`, `suspended`, `expired`, `window_not_in_plan`, `day_not_in_plan`, `window_closed`, `closed_today`, `already_issued`, `not_resident`, `away`, `hostel_unavailable`, `plan_retired`, `window_not_today`. An exception meal (outside the plan) needs `approve`, a reason, and the issuer is the approver.
* **Production:** `planned`, `in_preparation` (M17 issue for every linked ingredient line, all or nothing), `ready`, `serving`, `closed` (served plus leftover plus wasted must equal produced; unused ingredients go back with `return_to_store`; waste is costed), or `cancelled`.
* **Enrolment:** `active`, `suspended`, `cancelled`, `expired`; every change is versioned and audited. The sweep (daily) expires past-end enrolments; eligibility is also live, so a late sweep never feeds an expired plan.
* **Time zone:** India (IST) for service dates, windows and "today".

## 6. API (`/api/v1/cafeteria/**`)

Every route is wrapped in `tenantRoute(["notifications:read", "portal:read"], "core.rbac", ...)`: that is the door (held by every signed-in member). The database then decides by role, assignment, campus and family link. The school and the person come from the session, never from the body; a body with `tenant_id` or an unknown field is refused (strict schemas). A `404` can mean "not yours".

| Method | Path (under `/api/v1/cafeteria`) | Service call |
| --- | --- | --- |
| GET | `/facilities` | `facilities` |
| POST | `/facilities` | `saveFacility` |
| GET | `/facilities/[id]` | `facility` |
| POST | `/facilities/[id]/counters` | `saveCounter` |
| POST | `/facilities/[id]/windows` | `saveWindow` |
| POST | `/facilities/[id]/closures` | `setClosure` |
| DELETE | `/facilities/[id]/closures` | `removeClosure` |
| POST | `/facilities/[id]/staff` | `assignStaff` |
| DELETE | `/staff/[id]` | `endStaff` |
| GET | `/categories` | `categories` |
| POST | `/categories` | `saveCategory` |
| GET | `/items` | `items` |
| POST | `/items` | `saveItem` |
| POST | `/items/[id]/variants` | `saveVariant` |
| POST | `/items/[id]/status` | `setItemStatus` |
| GET | `/items/[id]/versions` | `itemVersions` |
| GET | `/facilities/[id]/menu` | `menu` |
| POST | `/facilities/[id]/menu` | `setMenu` |
| POST | `/menu-entries/[id]/status` | `setMenuEntryStatus` |
| GET | `/facilities/[id]/recipes` | `recipes` |
| POST | `/recipes` | `saveRecipe` |
| GET | `/recipes/[id]` | `recipe` |
| GET | `/recipes/[id]/scale` | `scaleRecipe` |
| POST | `/facilities/[id]/productions` | `planProduction` |
| GET | `/productions` | `productions` |
| GET | `/productions/[id]` | `production` |
| POST | `/productions/[id]/start` | `startProduction` |
| POST | `/productions/[id]/advance` | `advanceProduction` |
| POST | `/productions/[id]/close` | `closeProduction` |
| POST | `/productions/[id]/cancel` | `cancelProduction` |
| POST | `/facilities/[id]/waste` | `recordWaste` |
| GET | `/facilities/[id]/plans` | `plans` |
| POST | `/facilities/[id]/plans` | `savePlan` |
| GET | `/enrollments` | `enrollments` |
| POST | `/facilities/[id]/enrollments` | `enroll` |
| PATCH | `/enrollments/[id]` | `changeEnrollment` |
| POST | `/enrollments/[id]/bill` | `billEnrollment` |
| POST | `/facilities/[id]/eligibility` | `eligibility` |
| POST | `/facilities/[id]/issues` | `issueMeal` |
| GET | `/issues` | `issues` |
| POST | `/issues/[id]/void` | `voidIssue` |
| GET | `/hostels/[id]/mess` | `hostelMess` |
| GET | `/students/[id]/meals` | `studentMeals` |
| POST | `/facilities/[id]/shifts` | `openShift` |
| GET | `/shifts` | `shifts` |
| GET | `/shifts/[id]` | `shift` |
| POST | `/shifts/[id]/close` | `closeShift` |
| POST | `/shifts/[id]/review` | `reviewShift` |
| POST | `/facilities/[id]/orders` | `createOrder` |
| GET | `/orders` | `orders` |
| GET | `/orders/[id]` | `order` |
| POST | `/orders/[id]/confirm` | `confirmOrder` |
| POST | `/orders/[id]/pay` | `payOrder` |
| POST | `/orders/[id]/checkout` | `checkoutOrder` |
| POST | `/orders/[id]/cancel` | `cancelOrder` |
| POST | `/orders/[id]/void` | `voidOrder` |
| GET | `/orders/[id]/receipt` | `receipt` |
| POST | `/orders/[id]/refunds` | `requestRefund` |
| GET | `/refunds` | `refunds` |
| POST | `/refunds/[id]/decision` | `decideRefund` |
| POST | `/refunds/[id]/complete` | `completeRefund` |
| GET | `/charges` | `charges` |
| POST | `/facilities/[id]/charges/settle` | `settleCharge` |
| GET | `/dashboard` | `dashboard` |
| GET | `/reports/[kind]` | `report` |
| GET | `/audit` | `audit` |
| POST | `/facilities/[id]/notices` | `announce` |
| GET | `/facilities/[id]/documents` | `documents` |
| POST | `/facilities/[id]/documents` | `linkDocument` |
| DELETE | `/facilities/[id]/documents/[docId]` | `unlinkDocument` |

Errors: `400` or `422` bad shape; `401` not signed in; `403` the database refused the person (or `denied` with a reason such as `discount_over_limit`, `self_approval`); `404` not found or not yours; `409` a rule (`not_eligible:<reason>`, duplicate, already decided, short stock); `422` a value out of range.

Cron: `/api/cron/cafeteria`, once a day (`20 0 * * *`), row added to `docs/DEPLOY_MILESWEB.md`. It only expires finished enrolments and tells the family once; nothing depends on it for correctness.

## 7. Contracts with other modules

| Module | Contract | Status |
| --- | --- | --- |
| M3/M4 | Students and the verified link (`family_ok`). | Real, tested. |
| M11 | `fee_issue_invoice` for a meal-plan fee; `student_invoices` for settlement. **No generic POS payment or ad-hoc charge exists.** A `student_charge` order is a receivable limited by the enrolment's `charge_limit_paise`; finance raises an M11 invoice and links it with `caf_charge_settle_v1`. If M11 refuses, the plan's billing state becomes `blocked` and can be retried. | Plan billing real; POS payment contract MISSING in M11. |
| M12 | Ledger. `journal_entries.source_type` has no cafeteria value. | MISSING; nothing posted. |
| M17 | `inventory_record_movement_at` (`issue`, `return_to_store`). M17 has no food category, gram unit or batch/expiry: ingredients use category `other` and units `kg`, `liter`, `pcs`, `box`, `pack`, `set`. | Real, tested; food category MISSING in M17. |
| M18 | `private.notify` and `cafeteria.*` domain events. Delivery beyond in-app is M18's. | In-app real; email/SMS/WhatsApp EXTERNALLY UNVERIFIED. |
| M22 | No safe cafeteria dietary contract. M32 reads nothing and infers nothing. | MISSING; documented dependency. |
| M25 | `documents` linked as licence, food safety, inspection, pest control. | Real, tested. |
| M27/M28 | Roles, designations, campus scope. | Real, tested. |
| M30 | Not used: no payment provider exists for this. UPI is a typed, unverified reference. | n/a |
| M31 | `hst_allocations`, `hst_leaves`, `hst_hostels`, same conditions as `hst_mess_roster_v1`; read live at issue time. If M31 errors the answer is `hostel_unavailable`; no student is invented as eligible. | Real, tested including the failure path. |

## 8. Plugin decision

The module registry has no hostel or cafeteria key and no per-school activation exists for them. Following M31, routes are gated by the core RBAC layer plus the database's own capability checks. Selling the cafeteria as a separately switchable module needs a registry entry; that is a product decision, not invented here.

## 9. Reports (`GET /reports/{kind}`, no made-up figures)

`sales` (group by day, month, campus, facility, counter, window or method), `popular_items`, `entitlement_utilisation`, `hostel_mess`, `customer_mix`, `production` (planned, produced, served), `waste`, `ingredient_consumption`, `food_cost_margin` (an estimate: the recipe's cost per serving at the current M17 unit cost against what was sold, labelled as such; an item with no recipe or an unlinked ingredient shows no cost and no margin rather than a guessed one), `shifts` (cash variance), `refunds_voids`, `campus_performance`. Ranges are limited to 92 days (400 for monthly sales). Reports show counts and amounts, never student names; receipts show the customer as "Student".

## 10. Tests and results

| Check | Command | Result |
| --- | --- | --- |
| Database behaviour on the real migrations (PGlite) | `npx vitest run tests/db/cafeteria-m32.test.ts` | PASS, 33 tests |
| Service, schemas, route guards, cron guard (mocks) | `npx vitest run tests/unit/cafeteria-m32.test.ts` | PASS, 10 tests |
| Real PostgreSQL 17 with separate connections | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/cafeteria-m32-concurrency.pg.test.ts` | PASS, 6 tests (a disposable local server I started and stopped; the user's own PostgreSQL was not touched) |
| Security guards (398 scoped tables) | `npx vitest run tests/security` | PASS, 457 tests |
| Types | `npx tsc --noEmit -p .` | PASS |
| Lint | `npx eslint` on every changed path | PASS |
| Migration versions | `node scripts/check-migration-versions.mjs supabase/migrations` | PASS, 91 versions |
| Production build | `npx next build` (with the temporary workspace-root setting for this worktree, reverted) | PASS; 63 cafeteria routes listed |
| Full suite | `npx vitest run` | 3314 passed, 139 skipped (the 6 real-PG tests are skipped without a server), **5 failed: the same 5 that fail on the base**: `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, 2 in `site-phone-header`. Not caused by M32. |

What the database tests cover: facility, counter, window and closure set-up with campus scope; cross-school and cross-campus denial on every list and write; unauthorised price changes, discounts and voids; cashier versus manager separation; refund request, approval by a third person and completion; shift reconciliation with variance; cash, manual UPI and student-charge payments; idempotent order create, confirm and pay; tax maths (inclusive and exclusive, discount allocation); allergen notice; menu and sold-out; recipe scaling; production with M17 issue, short-stock rollback, waste and return; plans and enrolments; M31 roster eligibility (resident, away, not resident, hostel unavailable); duplicate meal issuance; exception meals; family views; reports; audit; announcements once per key; documents; no function open to `anon` or `authenticated`; no `caf_*` function reads M22.
Races on real PostgreSQL: eight connections racing for one counter (one shift), one cashier opening a second counter (refused), eight identical order keys (one order), eight checkouts of one order (one payment, one event), eight meal issues for one student (one meal), two productions racing for the same rice (stock never negative, one starts).

## 11. Known gaps and hosted limits (nothing here is hidden)

* **Hosted database:** the migration has never run on hosted Supabase. EXTERNALLY UNVERIFIED. The cron row in `docs/DEPLOY_MILESWEB.md` must be added on the server.
* **Browser:** no screen exists; nothing was verified in a browser.
* **Real payment:** none. UPI references are unverified text. No gateway, QR, card terminal or webhook exists. EXTERNALLY UNVERIFIED.
* **Real delivery:** only in-app notices are created. Email, SMS, WhatsApp and push for `cafeteria.*` events are M18's configuration and were not tested here.
* **M11:** no POS payment or ad-hoc charge contract; settlement is a manual link to an invoice.
* **M12:** no ledger posting; `accounting_state` is `not_posted`.
* **M17:** no food category, gram unit or batch and expiry; recipe units are limited to M17's.
* **M22:** no dietary contract; allergen and diet labels are the kitchen's declarations only.
* **Plugin gate:** see section 8.
* **Cash payout on refund** needs the actor's open shift; a manual UPI refund needs the typed return reference and a student-charge refund reduces the receivable; no money moves through this system.
* **Printing, barcode, QR and a hardware cash drawer** are not part of the backend.
* **Offline POS** is not supported; every sale is a live call.

## 12. Frontend screens and data contracts for Gemini Neon

All calls are `fetch` to the routes above with the session cookie; the JSON is what each route returns. Money is integer paise. Never send `tenant_id` or a user id. A `403` with a reason means "someone else must do this" or "not allowed"; a `404` can mean "not yours". Send a fresh `idempotency_key` (8 to 100 characters) per user action and **reuse it on retry**.

| Screen | Roles | Data |
| --- | --- | --- |
| Dashboard | Admin, manager, staff | `GET /dashboard?facility_id=` (today's sales, open shifts, meals issued, production state, pending refunds; only what the role may see). |
| Set-up | Admin, manager | `GET/POST /facilities`, `GET /facilities/{id}` (counters, windows, staff, closures, settings), `POST` counters, windows, closures, staff. Use `version` as `expected_version`. |
| Catalogue and price | Manager | `GET /items?facility_id=`, `POST /items`, `POST /items/{id}/variants` (price; a `403` means an approver must do it), `POST /items/{id}/status`, `GET /items/{id}/versions`. Show `allergen_notice` beside every allergen list. |
| Menu | Manager | `GET /facilities/{id}/menu?from=&to=&window_id=`, `POST` to set, `POST /menu-entries/{id}/status` (available, sold_out, cancelled). |
| Recipe and kitchen | Kitchen, manager | `GET /facilities/{id}/recipes`, `POST /recipes`, `GET /recipes/{id}/scale?servings=`, production plan, `start`, `advance`, `close`, `cancel`, waste. Show M17 short-stock errors (409) with the item named. |
| Plans and enrolment | Manager, mess office | `GET/POST /facilities/{id}/plans`, `GET /enrollments?facility_id=`, `POST /facilities/{id}/enrollments`, `PATCH /enrollments/{id}`, `POST /enrollments/{id}/bill`. |
| Meal issue | Kitchen, cashier, mess | `POST /facilities/{id}/eligibility` (check), `POST /facilities/{id}/issues` (issue), `GET /issues?facility_id=&date=`, `POST /issues/{id}/void`. Show the `not_eligible:<reason>` text in plain words. |
| Hostel roster | Mess manager | `GET /hostels/{id}/mess?facility_id=&window_id=&on=`: boarders with `away`, eaten or not. If it fails with `hostel_unavailable`, say so; never fall back to a guess. |
| POS | Cashier | Open shift, build an order from `GET /facilities/{id}/menu`, `POST /facilities/{id}/orders`, then `POST /orders/{id}/checkout` (or `confirm` then `pay`), receipt `GET /orders/{id}/receipt`, close shift with counted cash. |
| Orders and refunds | Manager, cashier | `GET /orders`, `GET /orders/{id}`, cancel, void, `POST /orders/{id}/refunds`, `GET /refunds`, `POST /refunds/{id}/decision`, `.../complete`. |
| Shifts | Manager | `GET /shifts`, `GET /shifts/{id}`, `POST /shifts/{id}/review`. |
| Student charges | Finance | `GET /charges?facility_id=`, `POST /facilities/{id}/charges/settle`. |
| Family | Parent, student | `GET /students/{id}/meals`. |
| Reports and audit | Manager, finance, auditor | `GET /reports/{kind}?from=&to=&group=&facility_id=`, `GET /audit`. |
| Notices and documents | Manager | `POST /facilities/{id}/notices`, `GET/POST /facilities/{id}/documents`, `DELETE /facilities/{id}/documents/{docId}`. |

UI states to design: not signed in, not allowed (403 with reason), empty, loading, duplicate replay (`replayed: true`), shift not open, window closed, sold out, short stock, hostel unavailable, payment unverified (UPI), charge pending billing, refund requested, approved, completed, variance on a closed shift.
