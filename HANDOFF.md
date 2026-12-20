# Handoff: Module 18, Communication

Branch `feat/m18-communication-claude`. Full detail: `docs/MODULE_18_COMMUNICATION_FINAL_REPORT.md`.

## State
Complete in this branch. Not merged, not deployed. Synthetic data and mocked providers only; no real message was sent.

## To turn it on (nothing is sent until all of this is done)
1. Apply migrations `20261219018001` and `20261219018002`.
2. Env: `NOTIFICATION_HASH_SECRET`, `CRON_SECRET`; for email `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`; VAPID keys for push; school channel configs for SMS and WhatsApp.
3. Cron `* * * * *` on `/api/cron/comms-outbox` (without it nothing is sent).
4. Screens: `/portal/principal/comms/platform` (Principal, Super Admin, Admin Staff).

## For other modules
* Send a notification: emit `comms.notify.requested` (schema_version 1) with a template key, category, channels, recipients `[{kind: "user"|"guardian", id}]` and flat variables.
* A school may override any platform default by approving its own version of the same key (a second person approves).
* M17's nine keys are seeded as platform defaults for in-app and email.

## Known gaps (also in the report)
* M15 does not emit `transport.emergency.raised`; M4 tables and an M25 storage contract do not exist here.
* No real provider was called. Guardian contact verification has no guardian-facing screen.
* One pre-existing failing test in the suite (`desk-modules-services` overdue SLA); it fails on the untouched baseline too.
