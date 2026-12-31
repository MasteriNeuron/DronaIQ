# DronaIQ Module 25 — Documents & Certificates (Backend & Integration Contracts)

**Owner:** `DRONAIQ-AGENT-03`  
**Branch:** `feat/m25-documents-certificates`  
**Migrations (collision-free with Module 9):**  
- `supabase/migrations/20261219025001_documents_certificates_lifecycle.sql` *(renumbered from `20261219000047`, which collided with Module 24's `20261219000047`; contents unchanged)*
- `supabase/migrations/20261219025003_documents_vault.sql` *(document vault, sharing, attachment tokens, reminders, audit; additive)*
- `supabase/migrations/20261219025002_m25_review_corrections.sql` *(renumbered from `20261219000048` which collided with Module 9's `20261219000048_exams_marks_ledger_locks_moderation.sql`; integration owner holds final authority on canonical ordering)*  
**Frontend:** See `docs/MODULE_25_DOCUMENTS_CERTIFICATES_REPORT.md`.

## 1. Complete Cross-Branch Migration Sequence

| Version | File | Branch / Owner |
|---|---|---|
| `20261128000001` – `20261209000046` | 44 base migrations (`000029`/`000030` unused) | Base (`9756769`) |
| `20261219025001` | `20261219025001_documents_certificates_lifecycle.sql` | Module 25 (`feat/m25-documents-certificates`) |
| `20261219000048` | `20261219000048_exams_marks_ledger_locks_moderation.sql` | Module 9 (`feat/m09-examinations-agent02`) |
| `20261219000049` | `20261219000049_exams_configuration_and_scheduling.sql` | Module 9 (`feat/m09-examinations-agent02`) |
| `20261219025002` | `20261219025002_m25_review_corrections.sql` | Module 25 (`feat/m25-documents-certificates`) |
| `20261219025003` | `20261219025003_documents_vault.sql` | Module 25 (`feat/m25-documents-certificates`) |

- `scripts/apply-migrations.mjs` requires unique 14-digit versions matching `/^(\d{14})_([a-z0-9_]+)\.sql$/`. All 4 above versions are unique and valid UTC timestamps.
- Note: `origin/main` ends at `20261201000045`; `feat/cards-gate-alumni-desk-push-v2` ends at `20261209000046`. Module 1 has no separate local migration branch in this repository.

## 2. Public QR Verification Contract (v2.0) & Disclosure Policy

- **Endpoint:** `GET /api/v1/verify/certificate/:token`
- **Auth:** Public (no login, no tenant header required).
- **Rate limit:** `20 / 60s` per client IP.
  - **Redis configured (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) & reachable:** `scope: "distributed"`.
  - **Redis configured & unavailable in production:** **`onDistributedError: "fail_closed"`** → returns **`503 rate_limiter_unavailable`** with `X-RateLimit-Scope: distributed_unavailable` and `Retry-After: 5`. **Never silently treats process-local memory as equivalent to distributed limiting.**
  - **Redis unconfigured:** explicitly returns `X-RateLimit-Scope: process_local` (single-instance deployments only; multi-instance production deployments must configure Redis).
- **Minimum-disclosure default (`disclosure_mode: "minimal"`):**
  - Neither `recipient_name` nor `class_label` is exposed publicly by default.
  - Switching a certificate type to `named_with_basis` is restricted to **`principal` / `super_admin`**, writes a dedicated DPDP audit entry (`certificate.public_disclosure_policy.updated`), stamps `public_disclosure_approved_by` / `public_disclosure_approved_at` server-side, and **rejects arbitrary free-text basis alone**. Both Zod and SQL `CHECK` constraints require:
    1. `public_disclosure_basis_code` ∈ `{statute_mandate, court_or_authority_order, explicit_guardian_consent, explicit_adult_student_consent, institutional_public_honour}`
    2. `public_disclosure_policy_ref` (documented policy/consent ref, ≥ 5 chars)
    3. `public_disclosure_basis` (summary, ≥ 5 chars)
    4. `public_disclosure_fields` (non-empty subset of `['recipient_name', 'class_label']`)
- **Token verification timing honesty:**
  - `verifyCertificateHash` and Node's defense-in-depth `compareHexDigestConstantTime` use `node:crypto.timingSafeEqual` on equal-length 32-byte decoded SHA-256 buffers.
  - PostgreSQL's B-tree index lookup (`WHERE vt.token_digest = p_token_digest`) is **not** claimed to be constant-time; confidentiality relies on 256-bit random token entropy + SHA-256 preimage hashing.

## 3. Shared-File Merge Matrix (Module 9 + Module 25)

| File | Module 25 (`feat/m25-documents-certificates`) | Module 9 (`feat/m09-examinations-agent02`) | Combined Merge Resolution |
|---|---|---|---|
| `lib/auth/rbac.ts` | Adds `certificates:request`, `certificates:clear_fees` to `PERMISSIONS`, `ALL_MANAGEMENT`, `PRINCIPAL_ONLY`, `accountant`, `teacher`, `parent`, `student` | Adds 11 `exams:*` permissions + `EXAM_PRINCIPAL`, `EXAM_MANAGEMENT`, `EXAM_TEACHER` | **Keep both additive hunks** (no overlapping permission names) |
| `lib/plugins/registry.ts` | Adds 2 perms + 12 `certificate.*` events on **`core.certificates`** | Adds 11 perms + 9 `examination.*` events on **`core.exams`** | **Keep both** (different plugin entries) |
| `core/events/handlers.ts` | Adds 5 `certificate.*` handlers | Untouched | Take M25 hunk cleanly |
| `tests/security/migrations-guard.test.ts` | Adds 14 M25 tables; `scoped.length` `190 → 204` | Adds 9 M09 tables; `scoped.length` `190 → 199` | Include all 23 new tables; set **`scoped.length` to `213`** |
| `tests/security/api-v1-guard.test.ts` | 1-line regex update (`create(?:CertificateVerify)?RateLimiter`) | Untouched | Take M25 line cleanly |
| `docs/DEPLOY_MILESWEB.md` | Added optional `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Untouched | Take M25 line cleanly |

## 4. Cross-Module Integration & Blocked Verification Items

- **Transport (Module 15):** No transport-specific dues ledger exists (`not_applicable` if no active assignment; `pending_integration` if active — never infers unpaid dues from active status).
- **Hostel (Module 31):** Not implemented (`pending_integration`).
- **Live DSC/eSign (Module 30) & live S3/Supabase Storage:** Adapters implemented; live credentials pending.
- **Multi-connection PostgreSQL concurrency (`tests/db/module25-concurrency.pg.mjs`):** **Blocked / NOT executed locally** (Docker, podman, `psql`, `pg_ctl`, `initdb` are absent, and `wsl` returned `E_ACCESSDENIED`). Must be run on a disposable local/CI PostgreSQL instance before final integration approval.
- **Real Redis / Upstash sandbox test:** **Blocked / NOT executed against a live Redis binary** (`redis-server` and `memurai-cli` are absent locally). The REST `/pipeline` request/response contract and fail-closed behaviour were tested via injected `fetchImpl`.
