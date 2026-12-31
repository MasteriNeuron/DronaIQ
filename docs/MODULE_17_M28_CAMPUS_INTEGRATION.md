# Module 17 x Module 28 (with Module 25 and Module 18): campus scope for inventory, procurement and assets

Branch `integration/m17-m28-campus-claude`. It is built on `feat/m17-inventory-procurement-claude` and now also contains Module 25
(`feat/m25-documents-certificates`, merged at `9d85efe`) and Module 18 (`feat/m18-communication-claude`, merged at `cf26665`), plus the parts of
Module 28 that Module 17 needs. The four source branches are not changed. This branch is for review; it is not merged and not deployed.
Evidence labels: **PASS** (run, passed), **FAIL**, **NOT RUN**, **EXTERNALLY UNVERIFIED**.

## The rule (Module 28's, reused)

One rule, from Module 28 (`private.campus_allows_user`, `private.campus_scope_state`, RPC `campus_access_v1`, TypeScript `getCampusAccess`). Module 17 adds no
second campus system.

| Person | Sees and acts on |
|---|---|
| School-wide (a principal with no campus limit, or no scopes set up) | Everything, including records with no campus. |
| One campus | Records of that campus. Never records with no campus. |
| Several campuses | Exactly those campuses. A new record needs a chosen campus (`422 campus_required`). |
| Suspended campus | Readable, not writable (`409 campus_suspended` / `P0409`). |
| Another campus, another school, or no membership | Not visible. A direct read is `404`, a write `403`. |

The answer is read from the database on every request, so a scope that was just revoked or a campus that was just suspended stops working at once.

## Where it is enforced (three layers)

1. **Database (cannot be bypassed by calling an API or RPC directly).** Migrations `20261219028901` and `20261219028902`.
   * `campus_id` (same-school foreign key, partial index) on locations, indents, orders, assets, stock transactions, adjustments, receipts, invoices,
     quotations, quotation exceptions, custody and maintenance logs, document links, and `from_campus_id` / `to_campus_id` on transfers.
   * `BEFORE INSERT` guards on every table that carries a person (recorder, approver, creator, requester) refuse a campus the person may not use (`42501`) and a suspended
     one (`P0409`). Approvals are checked independently of creation: an approver outside the campus is refused.
   * History is stamped when it is written and cannot be changed (`m17_campus_stamp_immutable`): moving a store to another campus later does not move its past movements.
   * A transfer validates both ends and stamps both. Stock stays atomic because the existing transfer function is unchanged (tested under concurrency).
   * An order whose campus contradicts its indent, or an asset whose campus contradicts its order, is refused (`22023`).
   * Restrictive read policies (`private.campus_scope_allows`) on the new campus tables and on stock levels and indent/order/receipt lines, for direct client reads.
2. **Service layer** (`lib/modules/inventory-procurement/campus.ts`, `createCampusGate`). Every list, detail, export, dashboard count and report goes through it:
   * `assert` (404 not found, 403 not allowed, 409 suspended) before every write and every action (decide, approve, match, release payment, capitalize, dispose);
   * `visible` / `filter` / `page` filter lists and exports to the person's campuses (scoped lists scan at most 5,000 rows and say `truncated` when that is hit);
   * `chooseCampus` validates a campus id sent by the client against the person's campuses on the server;
   * scoped people see an item's quantity as the stock at their own campuses' locations, and low-stock uses the same number.
3. **Screens.** A campus picker (`components/inventory-procurement/CampusField.tsx`) on new indents, orders and stores; a person with one campus has it filled in.
   It is a convenience only: the server checks the choice again.

## Create and approval workflows (the known problem is fixed)

Before this work a person limited to one or several campuses could not create an indent, order or asset (the existing create functions had no campus). Now
`m17_indent_create_v1`, `m17_po_create_v1` and `m17_location_save_v1` accept a campus, validated in the database, and the existing create functions are not changed: the chosen
campus travels in a transaction-local setting that `private.m17_default_campus` reads. School-wide people may leave the campus empty (a school-level record).
A receipt checks both the order and the store (`m17_receipt_campus_check_v1`); a mismatch is `422`.

Stock audits count a school-wide total, so they belong to the school and only school-wide people may start or approve one. The item catalogue is shared. A scoped person
cannot enter opening stock when creating an item, and must name a store (`location_id`) for a movement or an adjustment.

## Module 25: document references

* Procurement and asset document links store only `m25:doc:<uuid>`. The service refuses anything else (a storage key or URL is rejected by validation).
* Adding a link calls Module 25's resolver as the person: if Module 25 will not show them the document the link is refused (`422 document_unavailable`).
* Listing resolves each reference through Module 25's own service (the same code as `POST /api/v1/documents/resolve`): title, category, status, version and whether the person may
  download. The response never contains a storage key or a URL. Older opaque references are listed by label only (`ref_kind: "legacy"`), never with the key.
* Opening a document goes to Module 25 (`fileUrl`), which checks permission, writes its access log and returns a link that works for a few minutes.
* Uploading from a record creates the Module 25 document (category `procurement` or `asset`, office visibility, the record's campus, linked to the record), uploads it
  (hash, presigned PUT, confirm), then links its reference. A revoked certificate is flagged.
* Tested with synthetic files and Module 25's in-memory storage. A real S3 bucket was not used: **EXTERNALLY UNVERIFIED**.

## Module 18: notifications

* Module 17 only writes `comms.notify.requested` (`proc_notify_v1`); it sends nothing. Module 18's real handler (`buildCommsEventHandlers`) and worker consume it.
* **New here:** a request that belongs to one campus is announced to the managers allowed at that campus, not to every principal (`proc_notify_scoped_v1`, same event contract).
  People named directly (the requester) still get the outcome. A school-level record goes to school-wide managers.
* Proven with real Module 17 actions (indent create/decide, order create/approve, receipt with a rejection, invoice match with a discrepancy, quotation exception, stock
  adjustment request/decide) through the real handler and outbox, with in-app delivery and a recording email adapter: all nine template keys are produced, consumed and delivered
  in-app and by email, with no `template_missing` suppression. Nothing is sent to a real provider.

## Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS |
| ESLint on all 173 changed `.ts`/`.tsx` files | PASS (no output) |
| `tests/db/m17-m28-m25-m18-combined.test.ts` (PGlite: M17+M28+M25+M18, school-wide, single-campus, multi-campus, unauthorized, history, reports, M25 refs, M18 delivery, tenant isolation) | PASS 16/16 |
| `tests/db/m17-m28-campus-integration.test.ts`, `module17-*`, `inventory-procurement-ui` | PASS |
| `tests/db/m17-m28-campus-concurrency.pg.test.ts` on real PostgreSQL 17 (12 racing issues of 5 units, 8 racing transfers, opposite transfers, scoped vs allowed racing, double approval, duplicate notification, double indent approval) | PASS 7/7 |
| Existing real-PG suites on the same server (`module17-concurrency`, `comms-concurrency`, `module25-vault.pg`) | PASS (32 tests across the four files) |
| Migration replay on real PostgreSQL 17: 85 migrations including M4, M11, M12, M16, M17, M18, M25, M28 (`tests/db/module25-cross-module-replay.mjs`) | PASS 85/85, M4 and M28 smoke checks PASS |
| `next build` | PASS (needed two scratch-only edits for this worktree, reverted) |
| Full vitest | PASS except 6 baseline failures that are not caused by this work (below) |

Failures that also fail on the branch before this work: `financial-intelligence-3b` "large refund", `desk-modules-services` "overdue SLA", `hero-studio`,
`site-nonce-navigation`, `site-phone-header` (two). Everything else passes.

One real bug was found by the new tests and fixed: in `private.m17_campuses_of`, a missing record was treated as found with no campus (a PL/pgSQL `SELECT INTO` that
matches nothing leaves the flag NULL, not false). It is fixed (`v_found is not true`) and covered.

## Remaining limitations (honest)

* The Module 28 pieces carried here are its three migrations, helpers (`lib/modules/multicampus`) and database tests. Its RBAC changes, plugin manifest and HTTP routes are not
  carried (they sit on a much wider base): merging Module 28 itself is a separate decision.
* Stock audits are school-level; the item catalogue is shared; vendors are school-level.
* Ops intelligence (principal scans of inventory in migration 038) is school-level and not split by campus.
* A scoped list scans at most 5,000 rows and reports `truncated`; school-wide lists are paged by the database.
* Older document references are label-only until the file is uploaded again.
* The screens were not clicked through in a real browser (checked as markup and against the API contract).
* The inventory and asset **service-layer list filtering** is covered by the gate tests and the database tests, not by an end-to-end HTTP test against PostgreSQL (those two services
  use the Supabase client, which PGlite cannot stand in for; only their RPC paths are run against a real database).
* Live S3, a real email provider and a real Supabase project were not used: **EXTERNALLY UNVERIFIED**.
* The migrations are not applied to any real database. Whoever merges this and Module 28 must reconcile `tests/security/migrations-guard.test.ts` (updated here).
