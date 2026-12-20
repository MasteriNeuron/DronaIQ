# Module 17: Inventory and Procurement completion

Branch `feat/m17-inventory-procurement-claude`, based on `origin/main` `09fc27d`. Backend (commit `6c31773`), then the screens, read models, document references and notifications (second part, below).
Evidence labels: **PASS** (run, passed), **FAIL**, **NOT RUN**, **EXTERNALLY UNVERIFIED** (needs something outside this
sandbox: production, a real school, an owner decision).

## Status

**MODULE 17 IS FUNCTIONALLY COMPLETE FOR ITS APPROVED SCOPE, with the limits listed under "Part 2: honest limits".** Backend,
screens, security, the six workflows and the integrations that can be built from this repository are done and tested. This is
not "production ready": nothing has been applied to any real database, merged or deployed, the screens have been tested as
rendered markup and against their API contracts but not clicked through in a real browser, and Module 25 and Module 18 are only
partly integrated because their sides do not exist in this repository (details below).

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

## Part 2: screens, read models, documents, notifications (this session)

### Screens (principal portal, `/portal/principal/{inventory,procurement,assets}[/section]`)

One optional catch-all page per area, behind `PrincipalPageShell` and the same permissions as the API (the database enforces the two-person
rules again). Shared kit in `components/inventory-procurement/kit.tsx`: table on desktop and cards on a phone, search, pager, modal with
focus trap, loading skeletons, empty and error states with retry. No inline styles. Linked from the principal menu.

| Area | Section | What it does |
|---|---|---|
| Inventory | Overview | stock value, low stock, what is waiting for approval |
| | Items | list, search, filter, create, edit, CSV export |
| | Locations & stock | locations, stock per location |
| | Movements & transfers | issue, return, stock in, transfer between locations |
| | Stock audits | counts, variance, separate approval, reconciliation report |
| | Adjustments | request; "waiting for decision" list for a different principal; own requests flagged |
| | History & audit trail | movement history with filters and CSV export; audit trail by area or record |
| Procurement | Overview | the flow from indent to payment with counts waiting on someone |
| | Vendors | list, create, edit, approve or suspend (finance roles), scorecard |
| | Indents | create, approve or reject (second person), links to quotations and orders |
| | Quotations | add, side-by-side comparison, scoring, select (15-character justification if not the lowest), minimum setting, exceptions |
| | Purchase orders | create (from an indent or direct), approve with budget override reason |
| | Goods receipts | history, record a receipt with received / accepted / rejected / reason per line, replacement deliveries, idempotent |
| | Invoices & payment | enter against an order, three-way match, principal override, release payment |
| Assets | Register | list, search, filters, provenance, move, maintenance, disposal request and separate approval |
| | Capitalise receipts | accepted goods not yet in the register, one asset per unit, idempotent |

### New database objects (additive, `20261219017006` to `017008`)

- `017006` read models: `proc_grns_list_v1`, `proc_audit_trail_v1` (office roles only, never returns the IP hash), `asset_capitalizable_lines_v1`, `proc_summary_v1`.
- `017007` `procurement_document_links` (forced RLS, soft remove, partial unique index) with add, remove and list functions, audited.
- `017008` `proc_notify_v1`: emits `comms.notify.requested` (schema version 1) to resolved school members, deduplicated by key.
- Six new routes: `/api/v1/finance/procurement/{summary,grns,documents,documents/[id]}`, `/api/v1/inventory/audit-trail`, `/api/v1/assets/capitalizable`.

### Integrations

| With | State | Evidence |
|---|---|---|
| M12 Finance | Uses the existing contracts only (`post_journal_entry` via the invoice match and payment release); no change to M12 | workflow 2 PASS |
| M16 Library | M16's `library_acquisition_*` bind to M17's indents, orders and goods-receipt lines. Compatible. | M16's own 50-test suite PASS on M17 + M16 migrations; `tests/db/module17-library-acquisition.test.ts` (workflow 6) PASS with M16's migrations applied, SKIPPED on this branch alone because M16 is not here |
| M18 Communication | M17 **emits** `comms.notify.requested` for nine events (below). M18 must seed these template keys; until then M18 suppresses them as `template_missing`. Nothing is delivered by M17 itself. | emission, recipients, dedupe and sanitising PASS (`module17-completion.test.ts`); delivery EXTERNALLY UNVERIFIED |
| M25 Documents | **References only.** There is no M25 code, table or contract anywhere in this repository, so M17 stores an opaque reference (entity, kind, label, `document_ref`) and never a file or URL. Nothing is uploaded, fetched or signed. | link, replay, remove, re-link, cross-school refusal PASS; integration with real documents EXTERNALLY UNVERIFIED and NOT BUILT |
| M28 Multi-Campus | Not in this branch. Prepared and tested on **`integration/m17-m28-campus-claude`** (see `docs/MODULE_17_M28_CAMPUS_INTEGRATION.md` there). Neither M17 nor M28 changed. | 13 PGlite tests PASS on that branch; API lists not yet campus-filtered |

Notification template keys M18 must seed: `procurement.indent_pending`, `procurement.indent_decided`, `procurement.po_pending`, `procurement.po_approved`,
`procurement.grn_rejection`, `procurement.invoice_discrepancy`, `procurement.exception_pending`, `inventory.adjustment_pending`, `inventory.adjustment_decided`.
Emission is best effort from the service layer after the business write has committed: if emitting fails, the business action still stands and no notification is sent.

### The six workflows (all through the same services the API uses)

| # | Workflow | Result |
|---|---|---|
| 1 | Indent, three quotations, order (second approver), goods receipt with a rejection, replacement, inventory | PASS |
| 2 | Goods receipt, invoice, three-way match, override by a principal, payment once, books balance | PASS |
| 3 | Stock issue, transfer, reconciliation (hand edit detected) | PASS |
| 4 | Adjustment request, independent approval, stock update, no double posting | PASS |
| 5 | Asset receipt, capitalisation, register (idempotent, provenance) | PASS |
| 6 | Library acquisition, procurement, goods receipt | PASS with M16's migrations applied (scratch checkout); SKIPPED on this branch alone |

Workflows 1 to 5: `tests/db/module17-workflows.test.ts` (PGlite). Concurrency on a real PostgreSQL 17 server: the 7 earlier races plus
parallel document links (one live link) and parallel payment releases (exactly one payment): 9 of 9 PASS.

### Part 2 verification

| Gate | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `eslint` on everything this module touches, `--max-warnings 0` | PASS. Repo-wide `eslint .` still reports 13 warnings in files this module did not write (Aira, site preview, images) |
| `tests/inventory-procurement-ui.test.ts` (UI logic, every API path has a route that exports its method, every screen renders without inline styles) | PASS, 93 tests |
| `tests/db/module17-completion.test.ts` | PASS, 22 tests |
| `tests/db/module17-workflows.test.ts` | PASS, 5 tests |
| Earlier M17 suites after the notification hooks | PASS (46 tests across the three non-PG files) |
| `tests/security/migrations-guard.test.ts` | PASS (new table, count 210) |
| Full `npm test` | 4 FAIL, 2003 PASS, 9 skipped (the real-PG suite, skipped without `DATABASE_URL`). The 4 failures are in `hero-studio`, `site-nonce-navigation` and `site-phone-header`; they fail identically on `origin/main` `09fc27d` (checked), not caused by this module |
| Real PostgreSQL 17 suite (`DATABASE_URL`) | PASS, 9 of 9 |
| `next build` (Turbopack) | PASS with three scratch-only workarounds, all reverted and not in the repo: Google Fonts imports stubbed (no network), `web-push` stubbed (declared in `package.json` but absent from the shared `node_modules`), and `turbopack.root` widened (the worktree's `node_modules` is a junction). All new pages and routes appear in the route table |
| Real browser click-through of the screens | NOT RUN. The portal pages need a signed-in school session; there is no auth stack in this sandbox |

### Part 2: honest limits

- The screens are verified as server-rendered markup and against the API contract, not in a browser. Layout at phone widths, focus order and the
  modal flows have not been seen on a real screen.
- Notifications are emitted, not delivered, on this branch alone. Documents are references only here. **Both are superseded on the integration branch**: see "Part 3" below.
- Campus scope (M28) is on the integration branch only ("Part 3"). On this branch alone a campus-scoped person is not restricted by campus in these screens.
- A budget line picker needs a finance role; other roles see the order form without it.
- Stock audits use the existing service rules; the counter cannot approve their own count.
- Not built (unchanged from before): batches and expiry, FIFO valuation, vendor KYC, vendor ageing, debit notes, GRN accrual accounting,
  depreciation postings, asset verification, amount-threshold approval chains.

## Part 3: campus scope, Module 25 documents and Module 18 delivery (branch `integration/m17-m28-campus-claude`)

Work on the integration branch, not on this branch. Full details, rules and test results: `docs/MODULE_17_M28_CAMPUS_INTEGRATION.md`.

- **Campus scope (Module 28) across all of Module 17**: database guards, service-layer gate on every list, detail, export, dashboard and action, and a campus picker on the create forms. A school-wide
  principal keeps school-wide access; a single-campus person reaches only their campus; a multi-campus person sees exactly theirs and must choose one when creating. The earlier known problem (a
  scoped person could not create indents, orders or assets) is fixed. History keeps the campus it happened at.
- **Module 25**: document links hold only `m25:doc:<uuid>`; each is resolved through Module 25 with the viewer's own permissions, storage keys and private URLs never reach the browser, and a file can be
  uploaded from the record and linked.
- **Module 18**: the real handler consumes Module 17's events for all nine template keys (in-app and email test pipeline, nothing sent to a real provider). Campus requests notify only the managers allowed at
  that campus.
- Behaviour change for existing callers of the services: the inventory, asset and procurement read functions take the viewer (`{ tenantId, userId }`) instead of a tenant id, and a refusal can now come from the
  campus gate as `ApiError` 403/404/409 before the database answers (same meaning as `42501`, `P0404`, `P0409`). Three existing test files were adjusted to map those.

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
asset verification, amount-threshold approval chains, Facilities work orders (Module 23). The frontend is built (Part 2);
campus integration (Module 28) is prepared on a separate branch and not merged.

## External dependencies and owner actions

- Apply the five migrations to production only after the owner approves; take a database backup first (the plan has no
  automatic backups). EXTERNALLY UNVERIFIED against real production data: the backfill into the default location and the
  `NOT VALID` constraints have only run on synthetic data.
- Decide, per school, the quotation minimum before go-live.
- Module 12 (ledger) is a dependency only through `post_journal_entry`, which this module calls and does not change.

## Files

Migrations `20261219017001` to `20261219017008`; screens `components/inventory-procurement/**`; pages `app/portal/principal/{inventory,procurement,assets}/[[...section]]/page.tsx`; read-model and notification services `lib/modules/inventory-procurement/*`; services `lib/modules/inventory/{schemas,service}.ts`,
`lib/modules/assets/{schemas,service}.ts`, `lib/modules/finance/intelligence-service.ts`; 13 route files listed above;
tests `tests/db/module17-{inventory-procurement,completion,workflows,library-acquisition}.test.ts`, `tests/db/module17-concurrency.pg.test.ts`, `tests/inventory-procurement-ui.test.ts`.
