# Module 17 x Module 28: campus scope for inventory, procurement and assets

Branch `integration/m17-m28-campus-claude`, built on `feat/m17-inventory-procurement-claude`. Neither source branch is changed.
This branch is for review; it is not merged and not deployed.

## What this adds

One migration, `20261219028901_m17_campus_scope.sql`, numbered after Module 28's three. It needs Module 28's `campuses` table and
`private.campus_*` helpers, which is why it is not in the Module 17 branch.

| Piece | What it does |
|---|---|
| `campus_id` on `inventory_locations`, `purchase_indents`, `purchase_orders`, `fixed_assets` | Nullable, with a same-school foreign key `(tenant_id, campus_id) -> campuses (tenant_id, id)` and a partial index. |
| Write guards (triggers) | Stock movements and receipts (recorder and approver), both ends of a transfer, indent create and approve, order create and approve, asset creation. A campus-scoped person is refused (`42501`) outside their campuses, and may never write to a row with no campus. A suspended campus refuses writes (`P0409`). |
| Defaults | An order takes its indent's campus and may not contradict it. An asset bought on an order takes the order's campus. A person scoped to exactly one campus gets it on what they create. |
| `m17_campus_set_v1` | A school manager (`private.mc_can_admin`) assigns a campus to a location, indent, order or asset. Active campuses only. Decided indents and approved orders cannot move. Audited as `inventory.campus_set`. |
| `m17_campus_visible_ids_v1` | The ids a person may see, for the API to filter its lists with. |
| Restrictive read policies | `private.campus_scope_allows(tenant_id, campus_id)` for direct client reads. |

A school that has not set up campus scopes sees no change: Module 28 treats such users as school-wide.

## What was tested (PGlite)

* `tests/db/m17-m28-campus-integration.test.ts`: 13 tests, all PASS (schema, assignment rules, movements, transfers, adjustments, indents,
  orders, assets, reads, and a school with no scopes).
* Module 17's own suites (`tests/db/module17*`, `tests/inventory-procurement-ui.test.ts`) PASS on this branch.
* Module 28's database suites that this branch carries (`multicampus.test`, `multicampus-trust.test`) PASS on top of Module 17's migrations.
* `tsc --noEmit` PASS. 212 tests passed and 11 were skipped (the real-PostgreSQL suites, which need `DATABASE_URL`) across these suites.

## What is NOT done (honest limits)

* The API routes and screens do not yet pass a campus. `m17_campus_visible_ids_v1` and Module 28's `campusFilter` exist for that; nothing
  calls them from the Module 17 services yet. Today the database refuses a wrong-campus write, but a list still shows every row to a
  school-wide user and, through the service role, to a scoped user. Wiring the lists is the remaining integration work.
* A person scoped to several campuses cannot create an indent, order or asset through the existing create functions, because those do not
  accept a campus and there is no single default. They are refused rather than guessed. The create functions need a `campus_id` field.
* Only the four tables above carry a campus. Vendors, invoices, quotations and stock items are school-level by design here.
* This branch carries Module 28's three migrations, its helpers (`lib/modules/multicampus`) and its main database suites, but not its
  RBAC changes, plugin manifest, gap-matrix document or HTTP routes (they sit on Module 28's wider base). Three Module 28 test files that
  need those (`multicampus-contract`, `multicampus-remediation`, `multicampus-http`) are therefore left out here, not skipped or hidden:
  they belong to the full Module 28 merge, which is a separate decision.
* `tests/security/migrations-guard.test.ts` is not updated for Module 28's tables on this branch.
* Not run against a real PostgreSQL server; PGlite only.
