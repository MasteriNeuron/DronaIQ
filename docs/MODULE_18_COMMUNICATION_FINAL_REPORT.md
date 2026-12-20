# Module 18 — Communication Platform: Final Report

Branch `feat/m18-communication-claude` · baseline `9756769` (unchanged) · migrations `20261219018001_comms_platform_core.sql` and `20261219018002_comms_defaults_campaigns_library.sql`
Synthetic data and disposable databases only. No hosted Supabase, no real provider call, no real notification was sent.

## Verdict: COMPLETE IN THIS BRANCH, with four items that depend on other modules or real providers (section 6)

Every capability in the assignment is built, connected to real APIs and tested on synthetic data with mocked providers:
email, SMS, WhatsApp, push and in-app; outbox, workers, retries, dead letter; versioned templates with approval; guardian, student and staff recipients;
consent, opt-out, verification and preferences; quiet hours and rate limits; delivery history and reporting; **scheduled and bulk campaigns**;
secure webhooks; the **message centre** screens; role checks and a tamper-evident audit trail.
What I cannot claim: no real provider was called; M15 does not emit its emergency event; M4 has no tables here; M25 defines no storage contract (section 6).

Second pass (commit after `770189b`): migration `20261219018002_comms_defaults_campaigns_library.sql`, the M17 template keys, scheduled and bulk campaigns,
the M16 reservation consumer, a defect fix in enqueue, and the message centre UI.

## 1. What already existed (inspected first, reused, not duplicated)

| Capability | State at baseline | What I did |
|---|---|---|
| WhatsApp send with prepaid wallet (`notification_reserve/settle`), `message_logs`, `whatsapp_*` | IMPLEMENTED | Left alone. Fee events keep using it. |
| DLT SMS and Meta WhatsApp transport (`lib/modules/comms/transport.ts`), encrypted channel configs | IMPLEMENTED | Reused by the new SMS/WhatsApp adapters. |
| Legacy templates `comms_templates` (DLT ids, en/hi) | PARTIAL (no versions, no approval) | Kept as the provider registry; new versioned templates added beside it. |
| Guardian consent `comms_guardian_consents` | PARTIAL | Honoured as a stop by the new policy. |
| Broadcasts `comms_broadcasts` | PARTIAL | **BROKEN**: an urgent broadcast set `approved_by` to its creator (self-approval). Left in place; new emergency flow is four-eyes. |
| Web push `push_subscriptions` + sender | IMPLEMENTED, not unified | Added as a channel adapter. |
| In-app `in_app_notifications` | IMPLEMENTED | The outbox writes it. |
| Event outbox `domain_events` | IMPLEMENTED (5 attempts, no backoff) | Consumed through new handlers. |
| Webhook route with HMAC | PARTIAL: **no replay protection** | Added. |
| Email | **MISSING** | Added (Resend adapter, fail-closed). |
| Per-message outbox with lease, backoff, dead letter | **MISSING** | Added. |
| Template versioning and approval | **MISSING** | Added. |
| Contact verification | **MISSING** | Added. |
| Per-category consent, quiet hours, quotas, rate limits | **MISSING** | Added. |
| Immutable audit | **MISSING** | Added (hash chain). |
| Analytics and monitoring | **MISSING** | Added. |

## 2. Gaps completed

* **Outbox** (`comms_outbox`): unique `(tenant, dedupe_key)`; leased, `skip locked` claim with a claim token; policy re-checked at claim time;
  exponential backoff with jitter capped at one hour; dead letter after the last attempt (also when a lease expires on the last attempt);
  admin requeue (refused when the variables were already erased); message variables erased at every terminal state.
* **Delivery truth**: an external send is `sent` only with the provider's message id. `delivered` and `read` come only from a provider
  callback, and only forward (`sent → delivered → read`); late, replayed, out-of-order and cross-school callbacks change nothing.
  In-app becomes `delivered` in the same transaction as the notification. Push is `sent` only (the browser gives no receipt).
* **Templates**: versioned per tenant, channel and language; approval by someone other than the author; approved versions are immutable;
  placeholders must be declared; falls back to English.
* **Consent and preferences**: per channel and category; promotional needs an explicit opt-in; opt-out suppresses already queued messages;
  a provider STOP is a channel-wide stop that even critical messages respect on SMS, WhatsApp and email.
* **Contact verification**: code stored only as a keyed hash, 10-minute expiry, five attempts, five codes an hour; revoke suppresses waiting messages.
* **Quiet hours** (default 21:00–09:00 India time, per recipient override), **quotas** per channel per day, **10 non-critical messages a day per recipient per channel**.
  Critical, authentication and emergency messages skip quiet hours, quotas and the category choice.
* **Webhook replay protection**: only the body hash is stored; processed bodies are acknowledged and not processed again; a failed one answers 500 so the provider retries.
* **Emergency broadcasts**: create → a *different* principal approves → release. Nothing is queued before approval. Release locks the row
  (a double release fans out once). Released ones can be recalled (unsent messages cancelled). History cannot be edited or deleted.
* **Immutable audit**: per-school SHA-256 hash chain, update/delete/truncate refused, verification endpoint for principals.
* **Intelligence** (`comms_analytics_summary_v1`, `comms_critical_alerts_v1`): by channel totals, success rate, read rate, cost, failure and
  suppression reasons, daily failure trend, guardian engagement, undelivered critical messages, and the freshness of provider confirmations
  with an explicit stale flag. Aggregates only, no identities or contact details, school staff only, window at most 92 days.
  A cron raises one in-app alert per undelivered critical message (older than 15 minutes) to each principal.

## 2b. Second pass: what was added

* **A defect found by the new tests, fixed.** Enqueue refused every non-critical email, SMS and WhatsApp message that did not name a contact id
  (`contact_unverified`). The M17 event handler, the library handler and campaigns never name one, so **no event-driven email could ever have been sent**.
  Enqueue now looks up the recipient's own verified contact for that channel; with none, the message is still refused. Nothing is ever sent to an unverified address.
* **Platform default templates** (`comms_system_templates`, global, read-only at runtime, versions start at 1000). A school's own approved version always wins;
  the default is used only when the school has none. Seeded for in-app and email: the **nine M17 keys**
  `procurement.indent_pending`, `procurement.indent_decided`, `procurement.po_pending`, `procurement.po_approved`, `procurement.grn_rejection`,
  `procurement.invoice_discrepancy`, `procurement.exception_pending`, `inventory.adjustment_pending`, `inventory.adjustment_decided`,
  with exactly the variables M17's `proc_notify_v1` sends (checked from M17 commit `0b22992`), plus `library.reservation_ready` and `library.reservation_expired`.
  Variables named `*_paise` are shown as rupees in Indian grouping (`₹12,50,000`, `₹45,000.50`).
* **Scheduled and bulk campaigns** (`comms_campaigns`, `comms_campaign_create_v1`, `_cancel_v1`, `_list_v1`). The **server** resolves the audience from the school's own records
  (all guardians, a class or section, all staff, or one staff role); the browser never sends a recipient list. Categories: service, transactional, promotional (never critical;
  that stays the four-eyes emergency flow). Limits: 10,000 messages per campaign, at most 90 days ahead, office roles only. Each message goes through the normal policy
  (consent, verified contact, quiet hours, per-recipient limit, daily quota) and is queued with `next_attempt_at` set to the send time, so it is claimed only then. Cancelling stops unsent messages
  and erases their variables. Create and cancel are audited.
* **M16 library**: `library.reservation.ready` and `.expired` events carry only a reservation id. A new reader (`comms_library_reservation_audience_v1`) looks up who to tell from M16's own
  `library_reservations` (a student's guardians and the student, or the staff member). M16 is unchanged.
* **Message centre** (`/portal/principal/comms/platform`, six sections, mobile and desktop): Overview (analytics, undelivered critical alert, stale-confirmation warning), Delivery history (filters,
  detail with reason held back, send again), Scheduled & bulk, Templates (defaults and versions, draft, approve by a second person), Emergency alerts (raise, approve by a different principal, send, cancel),
  Limits & my settings (daily limits, own contacts with code verification, consent, quiet hours, audit-chain check). Buttons follow the permissions the API enforces; the database enforces the two-person rules again.
  Delivery history never shows message text, variables or the contact value.

## 3. Security evidence

* All 9 new tables have row level security enabled **and forced**; `anon`, `authenticated` and `service_role` have **no write grants**
  (writes only through `security definer` functions with `search_path = ''`, executable by `service_role` only). Tested by catalog queries.
* Column-level grants hide the contact value, code hash, claim token, provider message id and message variables from clients (tested).
* A parent reads only their own messages; staff read the school's; another school and a teacher read nothing (tested as `authenticated`).
* New permissions `comms:manage`, `comms:emergency`, `comms:emergency_approve` (principal only) added additively to `lib/auth/rbac.ts`.
* Webhooks: missing, wrong and malformed signatures return 401 before any database call; unconfigured school 503; unknown 404; oversize 413.
* Defects found and fixed by the tests while building: `created_by` omitted in template create; webhook claim stamped the real clock instead of the supplied time;
  a released emergency could not be recalled; enqueue was not serialised per dedupe key, so eight simultaneous duplicates were all counted against the quota (see section 4).

## 4. Tests (every check is reported as run)

Run on this branch after the second pass:

| Check | Result |
|---|---|
| `tests/db/comms-m18-complete.test.ts` (PGlite): nine M17 keys seeded and immutable; render with M17's exact variables; school version overrides default; **all nine M17 events through `comms.notify.requested` -> outbox -> in-app and email delivery**; duplicate event; opt-out; retry and dead letter; permanent failure; revoked contact; ten-a-day limit; another school's staff refused; campaigns (audience, schedule held until its time and released once, cancel, promotional needs consent, refusals, tenant isolation, RLS, audit); library reservation notices | **PASS 20/20** |
| `tests/comms-platform-ui.test.ts` (form rules, API paths against route files, no inline styles, every section renders, buttons follow permissions, rupee formatting) | **PASS 42/42** |
| `tests/db/comms-concurrency.pg.test.ts` on **real PostgreSQL 17** (disposable instance, port 55432, removed afterwards), now with a campaign test: 8 connections create 8 campaigns and cancel one 8 times | **PASS 9/9** |
| `tests/security/migrations-guard.test.ts` (adds `comms_campaigns`; `comms_system_templates` is a global table; scoped count 199 -> 200) | **PASS 224/224** |
| Earlier suites: `comms-platform` 25, `comms-emergency` 13, `comms-platform-units` 20, `comms-webhook-route` 7 | **PASS** (unchanged, inside the full run) |
| `tsc --noEmit` | **PASS** (exit 0) |
| `eslint .` | **PASS** (exit 0, no warnings) |
| Full `vitest run` | **1,624 passed, 1 failed, 9 skipped of 1,634** |
| `next build` (with three scratch-only workarounds, reverted: `turbopack.root`, a `turbopackIgnore` on the missing `web-push` package, and a `node_modules` junction) | **PASS** (exit 0); all 4 new routes and the new page are in the route table |

The one failure, `desk-modules-services` "overdue SLA", fails identically in the main checkout and is not caused by this module. The 9 skipped are the real-PostgreSQL suite when not enabled (8 + 1).
`financial-intelligence-3b`, reported failing in the first pass, passed in this run.

First-pass results (for the record): 25/25, 13/13, 20/20, 7/7, real PG 8/8, migration replay with M4, M9-M15, M16, M24 and with M25 instead of M24 (PASS both).
The replay was **not repeated** for `018002`; it was applied on real PostgreSQL 17 on top of the whole repository history only.

Negative control: the M17 event test failed first (every email suppressed as `contact_unverified`), which exposed the defect above.

## 5. Integrations with other modules

| Module | State |
|---|---|
| Any module | **IMPLEMENTED**: `comms.notify.requested` (schema_version 1, strict Zod contract). The dedupe key derives from the event id, so duplicate delivery is absorbed. |
| **M17 inventory and procurement** | **IMPLEMENTED and tested against M17's exact event shape** (built from `proc_notify_v1` at `0b22992`): nine template keys seeded, delivery through the outbox, consent, retry and dead letter. **Not tested against M17's own code running together with M18** (the two branches are not merged; M17's migrations are not in this branch). If M17 ever changes a variable name, rendering fails closed (`missing_variable`) instead of sending a wrong message. |
| M15 transport emergency | Consumer **IMPLEMENTED** (`transport.emergency.raised` -> emergency that waits for a principal). **No M15 branch emits this event**. NOT INTEGRATED until M15 adds the producer. |
| M16 library | **IMPLEMENTED** for `library.reservation.ready` and `.expired`: the recipient is looked up from the reservation, so M16 needs no change. `.queued` and `.cancelled` are deliberately not notified (no need to tell a person about their own queueing). Tested against the baseline `library_reservations` table, **not** against M16's own branch. |
| M4 guardian consent | Honoured through the legacy consent table and the preferences. M4's own tables are not in the baseline, so no dependency was added. NOT VERIFIED against M4. |
| M27 identity and authorization | Uses the existing RBAC (`comms:manage`, `comms:emergency`, `comms:emergency_approve`) and the existing tenant context. Nothing M27-specific exists in this branch to integrate. |
| M25 documents | No storage contract exists, so none was invented. Templates carry text only; no document link is attached to any message. |
| M11 fees | Existing `fee.overdue` / `fee.payment.received` handlers kept unchanged. Not moved onto the new outbox. |

## 6. External dependencies and what could not be verified

* **EXTERNALLY UNVERIFIED**: the Resend email API, DLT SMS (msg91/textlocal), Meta WhatsApp and web push were exercised only through fakes. No real send happened.
* Required configuration: `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM` (verified sender domain); DLT and WhatsApp templates registered **and approved** in `comms_templates`
  (otherwise the message fails permanently); `NOTIFICATION_HASH_SECRET`; `CRON_SECRET`; VAPID keys for push.
* Add the `* * * * *` cron for `/api/cron/comms-outbox` (row added to `docs/DEPLOY_MILESWEB.md`). Without it nothing is sent.
* With no email configuration the adapter does not exist: email messages wait queued; nothing is sent, dropped or marked delivered.
* Push gives no delivery receipt, so push messages stay `sent`.
* Undelivered-critical alerts are in-app only (no external paging).
* Platform default templates exist for in-app and email only. SMS and WhatsApp need provider-approved templates (DLT, Meta) registered by the school; none can be invented here.
* A campaign's delivery on SMS and WhatsApp additionally needs the recipient's verified contact; guardians are verified through the existing flow, which has no guardian-facing screen in this branch (the screen manages the signed-in user's own contacts).

## 7. Files

Migrations `supabase/migrations/20261219018001_comms_platform_core.sql` and `20261219018002_comms_defaults_campaigns_library.sql`; `components/comms-platform/*`; `app/portal/principal/comms/platform/`; `lib/modules/comms/platform/ui-logic.ts`; 3 new and 5 changed routes; `lib/modules/comms/platform/*`; 18 routes under `app/api/v1/comms/platform/`;
`app/api/cron/comms-outbox/route.ts`; additive edits to `core/wiring.ts`, `lib/auth/rbac.ts`, the comms webhook route, `.env.example`, `docs/DEPLOY_MILESWEB.md`;
tests as listed above plus `tests/db/pgReal.ts`, `pg.d.ts` and `BOOTSTRAP` exported from `tests/db/harness.ts`.
