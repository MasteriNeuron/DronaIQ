# Module 17: Inventory and Procurement completion (backend)

Branch `feat/m17-inventory-procurement-claude`, based on `origin/main` `09fc27d`. Backend only.
Evidence labels: **PASS** (run, passed), **FAIL**, **NOT RUN**, **EXTERNALLY UNVERIFIED** (needs something outside this
sandbox: production, a real school, an owner decision).

## Status

**BACKEND COMPLETE FOR APPROVED SCOPE.** This is not "production ready". Nothing here has been applied to any real
database, merged or deployed. Frontend screens, campus integration (Module 28) and the items in "Deferred" are not built.

## What was built, by phase

| Phase | Result | Migration |
|---|---|---|
| A. GRN correctness | A purchase order is `fully_received` only when accepted quantity satisfies every ordered line. A rejected delivery leaves it `partially_received`; a replacement delivery completes it. Cumulative accepted quantity can never exceed ordered (22023). Receipts carry an optional idempotency key; a replay returns the first receipt, a key reused on another PO is refused (P0409). The PO row is locked while receiving. | `20261219017001` |
| C. Inventory controls | Tenant-level `inventory_locations` and per-location `inventory_stock_levels`, backfilled into a default location. Atomic transfers. Reconciliation of per-location levels against the item total. One movement path (`private.inv_apply_movement`) used by every stock change, so stock cannot go negative. Adjustments need a request and a different approver. | `20261219017002` |
| B. Procurement to inventory | Indent and PO lines can link to an inventory item (a PO line inherits it from an indent line with the same code when that is unambiguous). A GRN line linked to an item stocks in its accepted quantity in the same transaction, exactly once. Unlinked lines stay valid and the receipt reports them as `not_stocked`. | `20261219017003` |
| D. Procurement controls | Per-school minimum number of quotations (default 3, principal-only setting, 0 turns it off). Quotation comparison with an evaluator's score and written justification. A purchase that is not the lowest quotation needs a justification. A direct purchase needs an exception that a different principal approves; it is single use. Journals are rejected unless they reconcile to the invoice total and credit only the vendor payable account. | `20261219017004` |
| E. Asset provenance | `fixed_assets` link to vendor, PO, GRN line and invoice (a consistency trigger refuses contradictory links). `fin_asset_capitalize_grn_line_v1` creates one asset per accepted unit, idempotently, at the PO line's pre-tax unit price. Depreciation maths and existing asset APIs are untouched. | `20261219017005` |

Migration order differs from the brief's letter order (A, C, B, D, E) because stock movement had to exist before the GRN
could call it. Migrations 031 and 036 are not modified. `post_journal_entry` is not modified (Module 12 owns the ledger).
All migrations are additive and guarded (`if not exists`, constraint-existence checks).

## API changes

All routes use `tenantRoute`; the RPCs also check the role themselves.

| Route | Methods | Permission |
|---|---|---|
| `/api/v1/inventory/locations` | GET, POST | `campus_ops:read` / `write` |
| `/api/v1/inventory/stock-levels` | GET | `campus_ops:read` |
| `/api/v1/inventory/transfers` | GET, POST | `campus_ops:read` / `write` |
| `/api/v1/inventory/adjustments` | GET, POST | `campus_ops:read` / `write` |
| `/api/v1/inventory/adjustments/[id]/decide` | POST | `campus_ops:approve` |
| `/api/v1/inventory/reconciliation` | GET | `campus_ops:read` |
| `/api/v1/finance/procurement/settings` | GET, PUT | `procurement:indent_create` (read), `procurement:po_approve` (write) |
| `/api/v1/finance/procurement/indents/[id]/comparison` | GET | `procurement:indent_create` |
| `/api/v1/finance/procurement/quotations/[id]/evaluate` | POST | `procurement:indent_create` |
| `/api/v1/finance/procurement/quotations/[id]/select` | POST | `procurement:indent_create` |
| `/api/v1/finance/procurement/exceptions` | GET, POST | `procurement:indent_create` |
| `/api/v1/finance/procurement/exceptions/[id]/decide` | POST | `procurement:po_approve` |
| `/api/v1/assets/capitalize` | POST | `campus_ops:write` |

Existing request shapes only gained optional fields: `inventory_item_id` on indent and PO lines, `location_id` on inventory
transactions, `location_id` and `idempotency_key` on the GRN header, provenance ids on asset creation. Existing error
contracts are kept; new ones are 403 (two-person rule), 409 (replay on the wrong PO, already decided), 422 (contradictory
provenance), 22023 as a validation error.

### Behaviour changes that existing callers will notice (all intentional)

1. A GRN that accepts fewer than ordered no longer marks the order received (the old "95 of 100 is received" rule was the bug).
2. `POST /inventory/transactions` with an adjustment type now returns 403: adjustments go through `/inventory/adjustments`
   so that a second person approves them.
3. Stock-audit approval rejects 403 when the approver is the person who counted.
4. A purchase order for a school with the default minimum needs three vendors' quotations, or an approved exception.
5. Payable journals that do not match the invoice total or credit a different account are refused.

## Database controls (what the database itself enforces)

- Maker-checker: `approved_by <> recorded_by` on `inventory_transactions` and `inventory_stock_audits`, plus the same rule
  inside the adjustment decision RPC. The constraints are `NOT VALID`, so legacy rows are not rewritten; every new row is checked.
- Row-level security is enabled and forced on all 8 new tables; `authenticated` can only select; writes go through
  service-role RPCs. Every new SECURITY DEFINER function has `revoke ... from public, anon, authenticated`.
- Composite `(tenant_id, id)` keys on `goods_receipt_lines` and `vendor_quotations` are added under distinct names, only if
  absent, so Module 16's own `add constraint ... tenant_id_id` works whichever branch merges first.
- No campus ids anywhere (Module 28 owns them).

New tables: `inventory_locations`, `inventory_stock_levels`, `inventory_transfers`, `inventory_adjustment_requests`,
`procurement_settings`, `quotation_evaluations`, `procurement_quotation_exceptions`, `asset_capitalizations`.

## Verification

All runs on a disposable PostgreSQL 16 or PGlite with synthetic data. Nothing touched a real database.

| Gate | Result |
|---|---|
| Rejected then replacement GRN, over-receipt blocked and atomic, idempotent replay | PASS (`module17-inventory-procurement.test.ts`, 24 tests) |
| Accepted quantity and PO status | PASS |
| Exactly-once stock-in, 8 parallel same-key GRNs on real PG16 | PASS (`module17-concurrency.pg.test.ts`, 3 consecutive runs) |
| Parallel receipts never exceed ordered (3 of 6 succeed, 9 accepted) | PASS (real PG16) |
| 16 parallel issues of 10 units: 10 succeed, none negative, reconcile ok | PASS (real PG16) |
| 16 parallel transfers: conservation holds | PASS (real PG16) |
| Racing adjustment decisions apply once | PASS (real PG16) |
| 6 parallel capitalizations give 6 distinct assets | PASS (real PG16) |
| Self-approval refused (RPC P0403, direct insert 23514), second person succeeds | PASS |
| Quotation minimum, justification, single-use exception | PASS |
| Journal validation (3 bad journals refused, good one posts) | PASS |
| Asset capitalization idempotency and provenance consistency | PASS |
| RLS and tenant isolation, cross-tenant item refused | PASS |
| Migration replay on a clean real PG16 | PASS (inside the concurrency suite) |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS, 0 errors (warnings are pre-existing) |
| `npm test` (full suite, real PG enabled) | PASS, 120 files, 1893 tests |
| `npm run build` | PASS, with two sandbox workarounds that are not in the repo: built in a scratch copy where the six Google Fonts imports in `app/layout.tsx` were stubbed (the sandbox cannot reach Google Fonts), and with `NODE_OPTIONS` unset (a sandbox flag the build workers reject). All 13 new routes appear in the route table. CI builds with network and should not need either. |
| M16 compatibility (see below) | PASS with one expected merge edit |

### Module 16 compatibility

Scratch checkout of `fix/m16-final-remediation-claude` (`3613386`) with the five M17 migrations added, M16 branch untouched:

- M16 library DB tests and service tests pass; M16 real-PG concurrency tests pass.
- M16's migration guard fails only its expected-table-list and scoped-count assertions, because M17 adds 8 tables. Whoever
  merges second must add the other branch's tables to `tests/security/migrations-guard.test.ts`. M17's version of that file
  lists M17's tables only.
- M16's `library-m16-lockorder` negative control is timing-based and failed 1 run in 10 both **with and without** M17, so it
  is a pre-existing flake, not caused by this module.

### Existing tests that had to change (and why)

- `tests/db/financial-intelligence-3b.test.ts`: the "95 of 100 accepted marks the order received" expectation now expects
  `partially_received` (behaviour change 1); the duplicate-GRN case expects 22023; the legacy setup sets the quotation
  minimum to 0 for its school because it builds purchase orders directly.
- `tests/ops-intelligence/ops-intelligence.test.ts`: its fixture recorded and approved the same inventory movement as one
  person, which the new maker-checker constraint correctly refuses. The fixture now uses a different approver.
- `tests/security/migrations-guard.test.ts`: the 8 new tables and the scoped-table count (201 to 209).
- `tests/db/harness.ts` (`BOOTSTRAP` exported) and `tests/db/rpcAdapter.ts` (`JSON_ARGS` exported): shared with the new real-PG suite.
- `lib/demo/runSeed.ts`: turns the quotation minimum off for the demo school before its direct purchase order.

## Known limitations

- Capitalization cost is the PO line's pre-tax unit price. Freight, duty and non-recoverable tax are not allocated.
- A quotation added through `fin_quotation_add` with `is_selected` bypasses the justification at selection time; the PO gate
  still enforces a justification for a non-lowest vendor.
- Legacy inventory rows are `NOT VALID` on the maker-checker constraints (new rows are fully checked).
- A principal's own exception request needs a second principal or a super admin to decide it.
- The quotation minimum is per school and defaults to 3; schools that buy without quotations must set it to 0 or use exceptions.
- A PO line inherits an item from an indent only when exactly one indent line shares its code; otherwise it stays unlinked.
- `tests/db/module17-concurrency.pg.test.ts` imports `pg` untyped (`@ts-expect-error`): the repo has the driver but no types.

## Deferred, deliberately not built

Batches and expiry, FIFO valuation, vendor KYC, vendor ageing, debit notes, GRN accrual accounting, depreciation postings,
asset verification, amount-threshold approval chains, frontend screens, campus integration (Module 28), Facilities work
orders (Module 23).

## External dependencies and owner actions

- Apply the five migrations to production only after the owner approves; take a database backup first (the plan has no
  automatic backups). EXTERNALLY UNVERIFIED against real production data: the backfill into the default location and the
  `NOT VALID` constraints have only run on synthetic data.
- Decide, per school, the quotation minimum before go-live.
- Module 12 (ledger) is a dependency only through `post_journal_entry`, which this module calls and does not change.

## Files

Migrations `20261219017001` to `20261219017005`; services `lib/modules/inventory/{schemas,service}.ts`,
`lib/modules/assets/{schemas,service}.ts`, `lib/modules/finance/intelligence-service.ts`; 13 route files listed above;
tests `tests/db/module17-inventory-procurement.test.ts` and `tests/db/module17-concurrency.pg.test.ts`.
