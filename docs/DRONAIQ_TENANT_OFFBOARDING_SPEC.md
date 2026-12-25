# DronaIQ: tenant offboarding specification

**Owner decision (2026-12-25): archive first.** Keep append-only records, revoke access, allow authorised export, apply
retention under an explicit policy, and never disable guards or cascade-delete protected records.

**Built** (migration `20261231000510`, `lib/offboarding`, `POST /api/v1/hq/schools/{id}/offboarding` and `/export`;
tests in `tests/db/school-offboarding.test.ts`): `suspended`, `export_ready`, `retention`, reinstatement, a
keep-everything retention policy. **Not built:** erasure, legal holds, storage files in the export, an encrypted stored
archive, two-person approval, an HQ screen, and checks that cron jobs, webhooks, the event worker and storage links
stop for an offboarded school. Erasure must not be built until the owner approves a retention schedule after legal review.

## 1. Before this was built (checked on the 1.2 schema)

- `tenants.status` is `trial`, `active` or `suspended`. The v1 API refuses a suspended school (403). Public pages,
  cron jobs, webhooks, the event worker and storage links were **not** checked for the same refusal.
- A school cannot be deleted, even an empty one: an append-only trigger rejects it, and HR and audit tables protect their
  rows. About 136 tables carry an immutability or append-only trigger (counted by trigger function name). Keep them.
- `erasure_requests` holds per-student requests with `legal_hold`. There is no school-level hold, export or tombstone.

## 2. States

`active` → `suspended` → `export_ready` → `retention` → `erasure_approved` → `tombstoned`.
Every move before `tombstoned` can be reversed. No state is skipped. Each move records who, when, why and evidence.

| State | Effect | Leaves when |
|---|---|---|
| suspended | No sign-in, writes, jobs, messages, payments or public site. Inbound gateway webhooks are still recorded, never dropped | A verified request from the school, or reinstatement |
| export_ready | Export and manifest produced and checked | The school confirms receipt, or the notice period set by the owner ends |
| retention | Read access only to two named HQ roles, each read audited | Every record class has passed its period and no hold applies |
| erasure_approved | Plan frozen and hashed | Two different people approved: the requester may not approve |
| tombstoned | Personal data erased or pseudonymised; a minimal tombstone remains | Terminal |

## 3. Export and manifest

One archive per school: a file per table (JSON lines) plus storage objects. The manifest lists every table and file with
row count, byte size and SHA-256, the schema version, the start time and the exporter. Verification recounts rows,
rechecks hashes and fails on any table with a `tenant_id` that is neither exported nor listed as excluded with a reason.
Secrets, password hashes, tokens and other schools' rows are excluded. The archive is encrypted, expires, and each
download is audited. A test with two synthetic schools must show none of school B in school A's export.

## 4. Legal holds

A hold names a school, a record class or a person, a reason, who placed it and a review date. It blocks erasure of what it
covers, not suspension or export. Only an authorised HQ role releases it, with a second approver.

## 5. Retention schedule (owner and legal to fill; blank means keep)

| Record class | Examples | Period | Action at end | Legal basis |
|---|---|---|---|---|
| Accounting and fees | journals, receipts, invoices, refunds | | | |
| Payroll and HR | pay runs, loans, statutory records | | | |
| Student academic record | marks, report cards, certificates | | | |
| Safeguarding and custody | custody orders, cases, gate passes | | | |
| Health | medical records, consents | | | |
| Consent and privacy proof | DPDP logs, erasure requests | | | |
| Audit logs | all `*_audit*` tables | | | |
| Communications | messages, notifications, delivery logs | | | |
| Website and media | pages, images | | | |

## 6. Erasure

- No generic tenant-delete and no disabling of triggers. Each record class gets its own reviewed, audited function that
  handles only its tables and refuses without an approved plan, an elapsed period and no hold.
- Append-only rows are not removed. Personal fields are pseudonymised only where legal review says this is required,
  through a narrow function that records what changed. Where it is not, the row stays.
- Accounts: a person who belongs to another school keeps their sign-in and that school's data.
- Storage objects are deleted by the manifest's key list, then listed again to confirm.
- Backups are not edited. Record the last backup that can contain the school and its expiry; keep the tombstone outside
  the database so that any restore re-applies the erasure before the system opens.
- Tombstone: school id, hashed slug, dates, approvers, manifest hash, holds released, backup expiry. No names of people.

## 7. Build order

1. Make suspension hold on every path, with tests. 2. Export, manifest, verifier. 3. Holds and states. 4. Only after
approval of section 5: per-class erasure functions, restore-replay test on a disposable copy.

## Owner decisions

Retention periods; who may request, approve and release; notice period; export format the school receives; backup
retention; whether HQ may read a school in `retention`.
