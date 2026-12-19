# Module 18 — Communication Platform: Final Report

Branch `feat/m18-communication-claude` · baseline `9756769` (unchanged) · migration `20261219018001_comms_platform_core.sql`
Synthetic data and disposable databases only. No hosted Supabase, no real provider call, no real notification was sent.

## Verdict: PARTIALLY COMPLETE

The communication platform itself is built and verified: outbox, retries, dead letter, templates, consent, verification, quiet hours,
quotas, provider-confirmed delivery, replay-safe webhooks, four-eyes emergencies, immutable audit and analytics.
It is **not** marked BACKEND COMPLETE because three things cannot be verified or finished from this branch (section 6):
no external provider was exercised, no other module emits the events that the requirement lists, and the Library (M16) event carries no recipient.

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

| Check | Result |
|---|---|
| `tests/db/comms-platform.test.ts` (PGlite: RLS, templates, enqueue, consent, verification, quiet hours, quotas, claim/lease/retry/dead letter, delivery monotonicity, STOP, acknowledgement) | **PASS 25/25** |
| `tests/db/comms-emergency.test.ts` (four-eyes, release, recall, audit chain and tamper detection, contact verification, analytics gating, critical alerts once, webhook replay) | **PASS 13/13** |
| `tests/comms-platform-units.test.ts` (render, email adapter fail-closed and classification, push, worker timeout / partial delivery / lost claim, event handlers and duplicate events) | **PASS 20/20** |
| `tests/comms-webhook-route.test.ts` (signature, replay, 500 retry, STOP, Meta) | **PASS 7/7** |
| `tests/db/comms-concurrency.pg.test.ts` on **real PostgreSQL 17** with separate connections (8 workers draining one queue; expired-lease race; double report; same dedupe key ×8 counted once; emergency released ×8 fans out once; approve vs reject; parallel wrong codes; parallel template versions; audit chain intact afterwards) | **PASS 8/8** |
| Negative control: the dedupe test **failed** (quota counted 8 instead of 1) before the advisory lock was added, then passed | demonstrated |
| `tests/security/migrations-guard.test.ts` (updated for the 9 new tables, count 190 → 199) | **PASS 222/222** |
| Migration replay with M4, M9–M15, M16 (final), M24 added, and again with M25 instead of M24 | **PASS** both |
| Migration version check across every worktree and branch | `20261219018001` is unique. Pre-existing and not mine: `…000047` is used by both M24 and M25, so they cannot be replayed together. |
| `tsc --noEmit` | **PASS** (exit 0) |
| `eslint` on all changed paths, zero warnings | **PASS** |
| Full suite once, real PostgreSQL enabled | **1,567 passed, 2 failed of 1,569** |

The 2 failures (`desk-modules-services` overdue SLA, `financial-intelligence-3b` refund prompt) also fail on the untouched baseline `9756769`
(run in the main checkout) and are not caused by this module.

## 5. Integrations with other modules

| Module | State |
|---|---|
| Any module | **IMPLEMENTED**: `comms.notify.requested` (schema_version 1, strict Zod contract). The dedupe key derives from the event id, so duplicate delivery is absorbed. |
| M15 transport emergency | Consumer **IMPLEMENTED** (`transport.emergency.raised` → emergency that waits for a principal). **No branch emits this event**: M15 emits only `transport.document.expiring` and `transport.speed.violation`. NOT INTEGRATED until M15 adds the producer. |
| M11 fees | Existing `fee.overdue` / `fee.payment.received` handlers kept unchanged (no duplication). Not moved onto the new outbox. |
| M4 guardian consent | Honoured through the legacy consent table and the new preferences. M4's own tables are not in the baseline, so no direct dependency was added. |
| M16 library | **Contract gap**: `library.reservation.ready` and similar carry no recipient. Needs an additive change on the M16 branch, which I may not touch. |
| M2 admissions, M25 certificates | Producers UNVERIFIED (not in the baseline); they can already use `comms.notify.requested`. |

## 6. External dependencies and what could not be verified

* **EXTERNALLY UNVERIFIED**: the Resend email API, DLT SMS (msg91/textlocal), Meta WhatsApp and web push were exercised only through fakes. No real send happened.
* Required configuration: `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM` (verified sender domain); DLT and WhatsApp templates registered **and approved** in `comms_templates`
  (otherwise the message fails permanently); `NOTIFICATION_HASH_SECRET`; `CRON_SECRET`; VAPID keys for push.
* Add the `* * * * *` cron for `/api/cron/comms-outbox` (row added to `docs/DEPLOY_MILESWEB.md`). Without it nothing is sent.
* With no email configuration the adapter does not exist: email messages wait queued; nothing is sent, dropped or marked delivered.
* Push gives no delivery receipt, so push messages stay `sent`.
* Undelivered-critical alerts are in-app only (no external paging).

## 7. Files

Migration `supabase/migrations/20261219018001_comms_platform_core.sql`; `lib/modules/comms/platform/*`; 18 routes under `app/api/v1/comms/platform/`;
`app/api/cron/comms-outbox/route.ts`; additive edits to `core/wiring.ts`, `lib/auth/rbac.ts`, the comms webhook route, `.env.example`, `docs/DEPLOY_MILESWEB.md`;
tests as listed above plus `tests/db/pgReal.ts`, `pg.d.ts` and `BOOTSTRAP` exported from `tests/db/harness.ts`.
