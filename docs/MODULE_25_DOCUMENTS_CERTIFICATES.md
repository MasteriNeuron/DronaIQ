# DronaIQ Module 25 — Documents & Certificates (Backend & Integration Contracts)

**Owner:** `DRONAIQ-AGENT-03`  
**Branch:** `feat/m25-documents-certificates`  
**Migrations:**  
- `supabase/migrations/20261219000047_documents_certificates_lifecycle.sql`
- `supabase/migrations/20261219000048_m25_review_corrections.sql`  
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
- **Rate limit:** 20 requests / 60s per client IP (`429 rate_limited`, `RateLimit-Limit`, `RateLimit-Remaining`, `Retry-After`).
  - **Scope transparency (`X-RateLimit-Scope`):** `distributed` when `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are configured and reachable; `process_local` when unconfigured or falling back to `MemoryRateLimitStore`.
- **Cache header:** `Cache-Control: no-store, max-age=0`.
- **Accepted tokens:**
  - v2 unpredictable 256-bit token: `DQT_<base64url>` (stored **only as SHA-256 hex digest** in `certificate_verification_tokens`).
  - Legacy code: `DQ-XXXX-XXXX-XXXX` (backwards-compatible lookup via `verify_certificate_by_code`).
- **Minimum-disclosure default (`disclosure_mode: "minimal"`):**
  - **Neither `recipient_name` nor `class_label` is exposed publicly by default.**
  - Optional disclosure requires explicit per-type configuration (`public_disclosure_mode = 'named_with_basis'`, non-blank `public_disclosure_basis`, and field allow-list `public_disclosure_fields ⊆ ['recipient_name', 'class_label']`), enforced by SQL `CHECK` constraints and Zod validation.
  - Even with opt-in, `tampered` responses omit identifiable fields.
- **Response (`200 OK`, default `minimal`):**

```json
{
  "contract_version": "2.0",
  "disclosure_mode": "minimal",
  "valid": true,
  "tamper_free": true,
  "verification_status": "valid",
  "school_name": "Example School",
  "certificate_type": "tc",
  "category": "student",
  "serial_no": "TC/MAIN/2026-27/0001",
  "academic_year": "2026-27",
  "is_duplicate_copy": false,
  "issued_at": "2026-12-19T06:00:00.000Z",
  "revoked_at": null,
  "expires_at": null,
  "superseded_by_serial": null,
  "verified_at": "2026-12-19T06:05:00.000Z"
}
```

- **Token verification timing honesty:**
  - Payload integrity (`verifyCertificateHash`) and the defense-in-depth Node digest confirmation (`compareHexDigestConstantTime`) **do** use `node:crypto.timingSafeEqual` on equal-length 32-byte decoded SHA-256 buffers.
  - The PostgreSQL B-tree lookup (`WHERE vt.token_digest = p_token_digest`) is **not** claimed to be constant-time; token confidentiality relies on 256-bit random entropy + SHA-256 preimage hashing.
- **Always excluded:** DOB, guardian names, contact details, address, admission number, internal UUIDs, revocation reasons, and private storage paths.

## 4. Authenticated API Inventory (`/api/v1/certificates/*`)

| Method & Path | Permission | Purpose |
|---|---|---|
| `GET /types` | `certificates:manage \| certificates:request` | List configurable certificate types |
| `POST /types` (`?seed=true`) | `certificates:approve` | Seed default catalogue or upsert type config (incl. disclosure policy) |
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

## 5. Cross-Module Integration Status

| Module | Ownership / Contract | Status |
|---|---|---|
| 3 — SIS | Read-only `students` via `sis-data-adapter.ts` | Integrated (verified locally) |
| 4 — Guardians | Read-only `guardians` / `student_guardians` | Integrated (verified locally) |
| 5 — Academics | Read-only `academic_sessions` | Integrated (verified locally) |
| 8 — Attendance | Read-only `student_attendance_records` summary | Integrated (verified locally) |
| 11 — Fees | Read-only `student_invoices` (`status != 'void'` and `balance_paise > 0`) | Integrated (verified locally) |
| 16 — Library | Read-only `library_loans` (unreturned/lost/damaged or `fine_status='pending'` with `fine_paise > 0`) | Integrated (verified locally) |
| 15 — Transport | Read-only `student_transport_assignments` — no transport dues ledger exists | **Pending dues source** (`not_applicable` if no active assignment; `pending_integration` if active — never infers unpaid dues from active status) |
| 18 — Communication | Outbox events via `core/events/handlers.ts` → `core/notifications` | Wired (no live emails/SMS sent) |
| 1 — Website | Consumes `GET /api/v1/verify/certificate/:token` (v2.0) | Contract published & tested |
| 31 — Hostel | `createPendingHostelClearanceAdapter()` | **Pending** (module not implemented) |
| 30 — Integrations (DSC/eSign) | `SignatureProvider` (`createUnconfiguredSignatureProvider` / `localMock`) | **Pending live credentials** |
| Private Vault (S3/Supabase Storage) | `CertificateVaultAdapter` (`mediaProvider.ts` / `localMock`) | Local mock tested; live bucket env pending |

## 6. Shared-File Changes (Zero Module 9 Overlap)

- `lib/auth/rbac.ts`: Additive only — added `certificates:request` and `certificates:clear_fees` to `PERMISSIONS` and relevant role arrays. `certificates:approve` remains principal/`super_admin` only. No exam/report-card permissions touched.
- `lib/plugins/registry.ts`: Additive only — added `certificates:request`, `certificates:clear_fees`, and 12 `certificate.*` event names to `core.certificates`.
- `core/events/handlers.ts`: Additive only — added 5 handlers (`certificate.requested`, `certificate.clearance_requested`, `certificate.issued`, `certificate.cancelled`, `certificate.reissued`).
- `tests/security/migrations-guard.test.ts`: Added 14 Module 25 tables to `expected` and bumped `scoped.length` from `190` to `204`.
- `tests/security/api-v1-guard.test.ts`: Updated 1 regex line for `verify/certificate/[code]/route.ts` to accept `createCertificateVerifyRateLimiter`.
- **Module 9 (Examinations & Assessments):** Zero files touched.

## 7. Local Verification, Concurrency & Teardown

- Embedded unit/DB tests use **`@electric-sql/pglite`** (vanilla single-connection WASM PostgreSQL). PGlite `Promise.all` tests do **not** prove true multi-connection concurrency.
- Multi-connection concurrency harness: `tests/db/module25-concurrency.pg.mjs` (refuses non-local hosts; requires a disposable local PostgreSQL instance via `DATABASE_URL`). Not executed in this environment because Docker, Supabase CLI, and `psql` are absent.
- No hosted/production Supabase database or live server was accessed.
