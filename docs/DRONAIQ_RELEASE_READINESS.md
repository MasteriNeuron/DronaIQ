# DronaIQ — Release Readiness (integration branch)

Branch `integration/dronaiq-platform-hardening-claude`. **Verdict: not ready for production, ready for a staging deployment** once the prerequisites below are met. The platform is **not declared fully
integrated**: branches merged is not the same as modules connected, and the matrix lists what is and is not (`DRONAIQ_CROSS_MODULE_INTEGRATION_MATRIX.md`).

## What this branch is

M16–M28 and M29–M38 (one lineage), M35 (full stack, merged in) and M4 (merged in), plus 10 platform migrations `20261231000250`–`20261231000310`. No hosted migration has been applied; no deploy, pull request or merge has been made.

## Migration order and recovery

Versions are unique (110 distinct, checked by `scripts/check-migration-versions.mjs`). The platform migrations sort after every module migration and only add functions, triggers and one column; none rewrites data.

| Version | What | Recovery |
| --- | --- | --- |
| `…000250` | M25 parent-record gate | re-create `private.doc_decide` from `20261219025003`, drop `private.doc_parent_gate` |
| `…000260` | M22 safeguarding boundary | re-create `wel_vis`/`wel_any` from M22, drop the two triggers |
| `…000270` | M23/M31 desk-ticket checks and link functions | drop the two public functions, two triggers, `private.desk_ticket_ref_ok` |
| `…000280` | M36 desk link (adds `itm_tickets.desk_ticket_id`) | drop functions, trigger, index, column; `hdk_ref_info` back to M38's copy |
| `…000290` | M35 pickup gate | re-create `ext_checkout_v1` from M35, drop `private.ext_m4_pickup_block` |
| `…000300` | Sensitive event boundary | drop two triggers, re-create `int_ingest_events_v1` from M30, drop the helper |
| `…000310` | Document link guard | drop three triggers and `private.doc_link_guard` |

Apply on a **staging copy first** and run the checks in "Staging prerequisites". The M4 migrations (`20261221000070`–`75`) are older versions that were never applied on the M29+ line; on a database that already ran M29+, they sort *before* migrations it has recorded. The migration runner must be told to apply out-of-order versions (or the database rebuilt from scratch on staging) — this is the single most likely deployment surprise.

## Cron (against `docs/DEPLOY_MILESWEB.md`)

Cron routes under `app/api/cron/`: aira, alumni, cafeteria, certificate-expiry, comms-outbox, compliance, daily, document-expiry, domain-events, helpdesk, hostel, iam, integrations, it-assets, reports, student-support, workflow. Each is documented in the deploy guide's table.
No new cron route was added. M35 (extended day), M22, M23, M21 and M4 have no sweeper: M35 checks authorisation validity at the moment of check-out, so nothing waits on a job. The M4 contact-change outbox (`fam_contact_outbox`) is claimed over an API (`claim_fam_contact_outbox`) by "the communication worker"; the service and API route exist but no worker in the repository drives them (M18's worker drains `comms_outbox`, a different table), so **a guardian's verification code is queued but never delivered** until that bridge exists. This is an M4/M18 integration gap, recorded in the matrix as outstanding, not a cron route.
`domain-events` (every 5 minutes) must run for M18 and M29 to see events; `integrations` (every minute) for M30 deliveries. Sensitive events are skipped by both M29 and M30 by design.

## Staging prerequisites

1. A staging Supabase project (never the hosted production one), rebuilt from migrations in order, including M4's.
2. `CRON_SECRET` and the cron jobs from the deploy guide pointed at staging only.
3. Real-PostgreSQL concurrency suites run against a local or staging server (`LIB_PG_URL`/`FAM_PG_URL`): M4, M17, M18, M25, M31–M38. Not run in this pass except where the test results say so.
4. Neon's M35 frontend brought to the repository's own rules (no inline `style=`, `requireAdmin` on admin pages), and the M34 and M38 frontends built (they do not exist yet).
5. Decisions: M35 billing contract with M11; M33 RSVP and consent owners; M22 historical safeguarding rows.
6. A human review of the fixture changes listed in `DRONAIQ_INTEGRATION_TEST_RESULTS.md` (tests whose setup had to change because the stricter behaviour is now correct).

## Externally unverified

Every provider, payment gateway, SMS/WhatsApp/email/push channel, e-signature, biometric device, MDM, SIS import and background-check adapter is a **mock**. Nothing in this branch proves a vendor works.
Hosted RLS behaviour, hosted `pg_cron`/network settings and real secrets are unverified. Browser behaviour is unverified (no frontend was changed or run).

## Known failing tests carried from the baseline

Five failures existed before this pass and are unrelated to it: `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, and two in `site-phone-header`. The time-dependent
`financial-intelligence-3b` refund test is flaky by date. Two **new, inherited** failures come from M35's frontend: `tests/unit/admin-core.test.ts` (console pages) and `tests/unit/site.test.ts` (inline styles). See the test results.

## Second remediation pass: what changed for release

New migrations, all after `20261231000320`, all additive, none applied anywhere hosted:
`20261231000330_platform_document_ref_guard.sql` (recovery: drop the five `*_doc_guard` triggers and `private.doc_ref_guard`),
`20261231000340_platform_attachment_open_restricted.sql` (recovery: re-apply the function body from `20261219025003_documents_vault.sql`),
`20261231000350_platform_m4_contact_outbox_to_m18.sql` (recovery: drop trigger `fam_contact_changes_closed`, `private.fam_contact_change_closed`, `public.fam_contact_outbox_pump_v1`, the `comms_outbox_id` column and the queued index; restore the status check without `queued`; the six system templates are append-only by design and may stay).
114 distinct versions, 0 problems.

**Database upgrade order.** Module 4's six migrations (`20261221000070` to `…75`) are older than the other migrations on this line. A database that already ran the later ones must apply them out of order (`supabase db push --include-all`, or applying the six files by hand before the newer ones). This was tested on real PostgreSQL 17: everything except M4 first, then M4, then the newer migrations gives the same platform objects and the same table protection as a clean build (`platform-upgrade-path.pg.test.ts`). A clean build on an empty database also passes.

**Rollback.** Migrations here are forward-only. To undo this pass: drop the objects listed above, then the earlier passes' objects in reverse order of version, and restore the previous application build. Data written meanwhile in `fam_contact_outbox` with status `queued` should be set back to `failed` before the status check is restored.

**Cron.** No new route. The existing `comms-outbox` job (every minute) now also moves Module 4 codes and notices to the M18 outbox and copies the outcome back; if that job stops, guardian verification codes stop arriving and changes simply expire after 24 hours. All 17 cron routes are in `docs/DEPLOY_MILESWEB.md`, are behind `CRON_SECRET` and are checked by `tests/unit/platform-cron-schedule.test.ts`. Required settings for delivery: `CRON_SECRET`, `AUDIT_IP_HASH_SECRET`, the email provider variables (`EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`; without them email messages wait in the outbox, nothing is marked sent), and the SMS provider setup with a registered DLT template for `family.contact_verification`, `family.contact_old_notice` and `family.contact_activated`.

**Real PostgreSQL.** All 25 real-database test files pass (194 tests, 0 skipped); commands are in the test results. Earlier statements in this file that these suites were not run are superseded.

**Still not release-ready on this line:** Neon's M35 frontend fails two repository guards; no browser QA; real SMS/email delivery, storage and payment providers are untested; M35 billing and M33 RSVP and consent have no contract.
