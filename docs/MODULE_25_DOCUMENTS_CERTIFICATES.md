# DronaIQ Module 25 — Documents & Certificates (Backend & Integration Contracts)

**Owner:** `DRONAIQ-AGENT-03`  
**Branch:** `feat/m25-documents-certificates`  
**Migration:** `supabase/migrations/20261219000047_documents_certificates_lifecycle.sql`  
**Frontend:** Not modified (backend-first phase).

## 1. Architecture & Compatibility

Module 25 extends the existing `023` foundation (`certificate_sequences`, `certificate_templates`, `issued_certificates`, `certificate_verification_logs`) **additively**. Existing routes, RPCs, tests, and `app/portal/print/[type]/[id]/page.tsx` remain backwards-compatible.

## 2. Certificate Lifecycle State Machine

```text
draft -> submitted -> under_review -> awaiting_clearance -> approved -> generated -> signed -> issued -> cancelled
```

Additional supported states: `changes_requested`, `on_hold`, `rejected`, `expired`.
Invalid transitions are rejected server-side (`409 invalid_transition`). Optimistic concurrency uses `version` (`expected_version`). Repeated submissions are idempotent per `(tenant_id, idempotency_key)`.

## 3. Module 1 Public QR Verification Contract (v2.0)

- **Endpoint:** `GET /api/v1/verify/certificate/:token`
- **Auth:** Public (no login, no tenant header required).
- **Rate limit:** 20 requests / 60s per client IP (`429 rate_limited`, `X-RateLimit-*` headers).
- **Cache header:** `Cache-Control: no-store, max-age=0`.
- **Accepted tokens:**
  - v2 unpredictable 256-bit token: `DQT_<base64url>` (stored **only as SHA-256 hex digest** in `certificate_verification_tokens`).
  - Legacy code: `DQ-XXXX-XXXX-XXXX` (backwards-compatible lookup via `verify_certificate_by_code`).
- **Response (`200 OK`, strictly non-PII):**

```json
{
  "contract_version": "2.0",
  "valid": true,
  "tamper_free": true,
  "verification_status": "valid",
  "school_name": "Example School",
  "certificate_type": "tc",
  "category": "student",
  "serial_no": "TC/MAIN/2026-27/0001",
  "academic_year": "2026-27",
  "recipient_name": "Student Name",
  "class_label": "Class 10-A",
  "is_duplicate_copy": false,
  "issued_at": "2026-12-19T06:00:00.000Z",
  "revoked_at": null,
  "expires_at": null,
  "superseded_by_serial": null,
  "verified_at": "2026-12-19T06:05:00.000Z"
}
```

- **Possible `verification_status` values:** `valid`, `cancelled`, `superseded`, `expired`, `revoked`, `tampered`.
- **Error codes:** `400/422` invalid format, `404` not found (identical for unknown/draft/pending tokens), `429` rate limited.
- **Excluded fields (never returned publicly):** DOB, guardian names, contact details, address, admission number, internal UUIDs, revocation reasons, private storage paths.
- **Audit:** Every scan writes to `certificate_verification_logs` with keyed IP hash (`AUDIT_IP_HASH_SECRET`) and constant-time SHA-256 hash verification result.

## 4. Authenticated API Inventory (`/api/v1/certificates/*`)

| Method & Path | Permission | Purpose |
|---|---|---|
| `GET /types` | `certificates:manage \| certificates:request` | List configurable certificate types |
| `POST /types` (`?seed=true`) | `certificates:approve` | Seed default catalogue or upsert type config |
| `GET/POST /template-versions` | `certificates:manage` | List or create versioned templates |
| `POST /template-versions/:id/approve` | `certificates:approve` | Approve template version |
| `GET/POST /serial-policies` (`?view=ledger`) | `certificates:manage` / `certificates:approve` | Manage serial policies & view immutable serial ledger |
| `GET/POST /requests` | `certificates:manage \| certificates:request \| certificates:clear_fees` | List/create idempotent certificate requests (role-scoped) |
| `GET /requests/:id` | `certificates:manage \| certificates:request \| certificates:clear_fees` | Request detail, history, clearances & approvals |
| `POST /requests/:id/transition` | `certificates:manage \| certificates:approve \| certificates:request` | Validated state transition with optimistic concurrency |
| `POST /requests/:id/clearances` | `certificates:manage \| certificates:clear_fees \| certificates:approve` | Trigger parallel No-Dues checks or record/waive decision |
| `POST /requests/:id/approve` | `certificates:approve` | Maker-checker approval (+ documented override) |
| `POST /requests/:id/issue` | `certificates:approve` | Generate, optionally sign, allocate serial, lock template, write immutable snapshot & token |
| `POST /:id/cancellations` | `certificates:manage \| certificates:approve` | Request / review / approve cancellation & replacement link |
| `GET /:id/download` | `certificates:manage \| certificates:request` | Short-lived signed private URL (300–900s) + download audit log |

*(All legacy `/api/v1/certificates/*` endpoints remain unchanged and active.)*

## 5. Cross-Module Integration Status

| Module | Ownership / Contract | Status |
|---|---|---|
| 3 — SIS | Read-only `students` via `sis-data-adapter.ts` | Integrated (verified locally) |
| 4 — Guardians | Read-only `guardians` / `student_guardians` | Integrated (verified locally) |
| 5 — Academics | Read-only `academic_sessions` | Integrated (verified locally) |
| 8 — Attendance | Read-only `student_attendance_records` summary | Integrated (verified locally) |
| 11 — Fees | Read-only `student_invoices` clearance adapter | Integrated (verified locally) |
| 16 — Library | Read-only `library_loans` clearance adapter | Integrated (verified locally) |
| 15 — Transport | Read-only `student_transport_assignments` adapter | Integrated (verified locally) |
| 18 — Communication | Outbox events via `core/events/handlers.ts` → `core/notifications` | Wired (no live emails/SMS sent) |
| 1 — Website | Consumes `GET /api/v1/verify/certificate/:token` (v2.0) | Contract published & tested |
| 31 — Hostel | `createPendingHostelClearanceAdapter()` | **Pending** (module not implemented) |
| 30 — Integrations (DSC/eSign) | `SignatureProvider` (`createUnconfiguredSignatureProvider` / `localMock`) | **Pending live credentials** |
| Private Vault (S3/Supabase Storage) | `CertificateVaultAdapter` (`mediaProvider.ts` / `localMock`) | Local mock tested; live bucket env pending |

## 6. Local Verification & Teardown

- Local testing uses **`@electric-sql/pglite`** (embedded vanilla PostgreSQL — Docker, Supabase CLI, and `psql` are not installed in this environment).
- No hosted/production Supabase database or live server was accessed.
- PGlite tests validate SQL migrations, FKs, constraints, triggers, RPCs, and RLS policies; they do **not** replace full Supabase Storage/Auth integration verification during staging.
- Teardown: in-memory PGlite instances are disposed automatically when Vitest exits.
