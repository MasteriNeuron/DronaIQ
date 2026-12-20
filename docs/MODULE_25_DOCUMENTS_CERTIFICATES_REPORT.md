# Module 25 — Documents & Certificates: completion report

Branch `feat/m25-documents-certificates`, based on `9756769`. Nothing here is merged or deployed.

## 1. What was added on top of the existing certificate lifecycle

The existing work (templates, serials, QR verification, approvals, printing, no-dues; migrations `025001`, `025002`) is kept as it was. This pass adds a private document vault, the screens for it and the integration contracts.

### Migrations (globally unique versions)
| Version | File | Note |
|---|---|---|
| `20261219025001` | `documents_certificates_lifecycle` | Renamed from `…000047`, which collided with Module 24. Contents unchanged. |
| `20261219025002` | `m25_review_corrections` | Existing. |
| `20261219025003` | `documents_vault` | New, additive. |

Module 24's branch was not touched. All three versions were checked against every branch for uniqueness.

### Vault (`025003`)
- Tables: `documents`, `document_versions`, `document_shares`, `document_attachment_grants`, `document_reminders`, `document_requirements`, `document_access_log`. Forced RLS, and **no** privilege for any client role or for the service key on the tables. All access goes through `docs_*_v1` functions granted to `service_role` only.
- Private by default. Visibility is `private | office | subject | guardian`. Every read, download, share and attachment open is decided in the database (`private.doc_decide`) and logged, including denials.
- Tenant isolation on every function. Campus isolation uses Module 28's `private.campus_allows_user`, looked up dynamically; an unknown campus code is denied. Guardian access uses Module 4's `private.fam_access_reason`, with a category mapping (academic→results, fee→fees, medical→health, other→documents).
- Versions: begin → upload to the existing object store with a short-lived presigned URL → confirm. Confirm re-reads the object and checks size, SHA-256 and the file's leading bytes; a mismatch abandons the version. One active version per document. Stored content is immutable.
- Certificates: a revoked certificate is refused to non-office roles and flagged for office. A certificate's file cannot be replaced; revoke and reissue.
- Expiry: `docs_expiry_scan_v1` creates one reminder per document/expiry/lead time and emits `document.expiring` / `document.expired`. Cron: `/api/cron/document-expiry` (also sweeps abandoned uploads).
- Requirements and a "missing documents" report per student or staff member; summary report; audit list (principal only).

### Server (`lib/modules/documents/`)
`service.ts` (storage keys never leave it), `storage.ts` (read links clamped to 300–900 s), `schemas.ts`, `routes.ts`, `bulk.ts`, `server.ts`. Storage uses the existing provider (`lib/storage/mediaProvider.ts`, additive helpers only). New permissions `documents:read|write|admin|audit`.

API: `/api/v1/documents` (list, create), `[id]` (get, patch), `[id]/status`, `[id]/versions` and `/confirm`, `[id]/file`, `[id]/shares`, `[id]/attachments`, `attachments/open`, `resolve`, `report`, `missing`, `requirements`, `audit`, `sync-certificate`, `/api/v1/certificates/bulk/requests` and `bulk/issue`.

### Frontend
- `/portal/principal/documents`: Overview, Library (filters, upload, detail drawer, versions, share), Certificates (requests, issued, bulk request, clearances, approve, issue, revoke), Audit.
- `/portal/principal/documents/print`: bulk print, one certificate per page.
- `/portal/documents`: "My documents" for parents, students and staff.
- `/portal/documents/open/[token]`: opens an attachment only when the person presses the button.
- Loading, empty and error states, field validation, responsive layout. Tailwind classes only. The admin console was not changed.

## 2. Integration contracts

| Module | Contract | State |
|---|---|---|
| M3 | Student records (`public.students`) are the subject of student documents. | Used. |
| M4 | `fam_access_reason` gates guardian access | Verified against the real function (see §3). |
| M17 | Opaque reference `m25:doc:<uuid>`; `POST /api/v1/documents/resolve` returns whether the caller may use it. M17 stores any 3–500 character string, so nothing breaks for older values (they resolve as `unsupported_reference`). | M25 side done. **M17 must adopt it** (next task). |
| M18 | `docs_attachment_issue_v1` returns a one-time-use, recipient-bound token (`m25:att:<token>`, only its SHA-256 is stored); open page `/portal/documents/open/<token>`. No key or URL goes in a message. | M25 side done. **M18 must switch to it** and add `document.shared` / `document.expiring` templates. Until then M25 uses `core/notifications`. |
| M28 | Campus scope | Verified against the real function. |
| M11/M12 | Fee dues feed the no-dues clearance | Existing. |
| M16 | Library clearance | Existing. |
| Transport, hostel clearance | `pending_integration` | **Not integrated.** |

## 3. Checks

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS |
| ESLint (new and changed code) | PASS, 0 errors, 0 warnings |
| Full suite (`vitest run`) | 1610 passed, 2 failed, 7 skipped. The 2 failures (`desk-modules-services` overdue SLA, `financial-intelligence-3b` large refund) also fail on the main checkout and are not related to M25. |
| M25 vault, PGlite (`module25-vault`, `-service`) | PASS |
| UI logic (`module25-documents-ui`) | PASS, 33 tests |
| Repo migration guard (`migrations-guard`) | PASS, after the new tables were listed |
| Real PostgreSQL 17 concurrency (`DOCS_PG_URL`, local disposable) | PASS, 7 of 7: 12 racing uploads, 10 concurrent confirms, attachment `max_uses` across 12 connections, 8 idempotent creates, 8 shares, 6 expiry scans, archive vs upload |
| Cross-module migration replay, real PG17 (`tests/db/module25-cross-module-replay.mjs`) | PASS, 103 of 103 migrations (baseline + M4, M9, M10, M11, M12, M16, M17, M18, M24, M28 + M25), no duplicate versions; 19 of 19 smoke checks against the **real** M4 and M28 functions |
| `next build` | PASS (needed two scratch-only workarounds for building in a worktree; reverted, not committed) |
| Live S3 upload, download and presigned URL behaviour | EXTERNALLY UNVERIFIED. Covered with an in-memory storage and the provider's signing logic only. |
| DSC / eSign | EXTERNALLY UNVERIFIED. Not integrated. |
| Real notifications | NOT RUN, by constraint. |
| Browser/visual run of the pages | NOT RUN. Logic tests and a production build only. |

The PG17 tests only run when `DOCS_PG_URL` points at a local server; otherwise they are skipped.

## 4. Limitations and follow-up work for others
- M4 has no "documents" category; M25 maps to the nearest existing ones.
- The print route has one template (`transfer-certificate`) for every certificate type.
- Transport and hostel clearance stay `pending_integration`.
- The admin console integrations list was not modified (owner rule).
- M17 and M18 each need a small adapter (above). Their branches were not touched.
- The pre-existing remote branch reported earlier (`c120d25`) could not be verified: `git ls-remote origin` showed no `feat/m25-documents-certificates` before this push.
