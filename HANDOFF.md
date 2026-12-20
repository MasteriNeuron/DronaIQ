# Handoff — Module 25 (Documents & Certificates)

Branch `feat/m25-documents-certificates` (base `9756769`). Full detail: `docs/MODULE_25_DOCUMENTS_CERTIFICATES_REPORT.md`.

## State
Done and tested locally; pushed for review. Not merged, not deployed.

## Migrations
`20261219025001` (lifecycle, renamed from `…000047`), `025002` (corrections), `025003` (vault). Apply in order. They do not collide with any other branch's versions.

## Run the checks
- `npx tsc --noEmit`, `npx eslint <paths>`, `npx vitest run`.
- Real PG17 tests: start a **local disposable** PostgreSQL and run `DOCS_PG_URL=postgres://postgres@127.0.0.1:<port>/postgres npx vitest run tests/db/module25-vault.pg.test.ts`.
- Cross-module replay: copy this branch's migrations plus the other modules' added migrations into one folder, then `node tests/db/module25-cross-module-replay.mjs <folder>` (set `REPLAY_PG_PORT`).
- `next build` in a git worktree needs `turbopack.root` and a `turbopackIgnore` on the `web-push` import as scratch-only edits.

## Known failing tests unrelated to M25
`desk-modules-services` (overdue SLA) and `financial-intelligence-3b` (large refund) fail on the main checkout too.

## Cron
Add `/api/cron/document-expiry` (bearer `CRON_SECRET`), daily; see `docs/DEPLOY_MILESWEB.md`.

## Adapters other modules must add
- **M17:** store `m25:doc:<uuid>` in `procurement_document_links.document_ref`; check access with `POST /api/v1/documents/resolve`. This is the next task, on `integration/m17-m28-campus-claude` (`91ecce0`). Not started.
- **M18:** use the attachment token (`m25:att:<token>`, open page `/portal/documents/open/<token>`); add `document.shared` and `document.expiring` templates.

## Not done / not verifiable here
Live S3, DSC and eSign (externally unverified); transport and hostel clearance (`pending_integration`); a browser run of the new pages.

## Design rules to keep
Denials return "not found" instead of raising, so the denial's audit row is kept. Storage keys never leave `lib/modules/documents/service.ts`. The vault tables have no client or service-key grants; add functions, not grants.
