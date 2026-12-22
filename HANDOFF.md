# HANDOFF

Last updated: 2026-12-22 (Module 24 completion).

## Module 24 — Events & Activities (branch `feat/m24-events-activities-claude`)

Status: backend complete, pushed, not merged, not deployed. Full report and the frontend API handoff: `docs/MODULE_24_FINAL_REPORT.md`.

- Migration `supabase/migrations/20261222000130_events_completion_m24.sql` (adds to, does not edit, `…047`): campus scope, visibility, ownership, honest schedule changes, reminders, resources/rooms, budget, support requests, guests, audit list.
- Code: `lib/modules/activities/{schemas,events-v1}.ts`, routes under `app/api/v1/activities/events/**`, calendar feed fix in `lib/modules/calendar/service.ts`, daily reminders in `app/api/cron/daily/route.ts`, notification types in `core/events/handlers.ts`.
- Fixed on the way: the earlier events schemas threw on import under zod 4.6.7; waitlist numbers left gaps after promotion.
- Tests: `tests/db/events-completion-m24.test.ts` (PGlite), `tests/unit/events-completion-m24.test.ts`, `tests/db/events-m24-concurrency.pg.test.ts` and `…integration.pg.test.ts` (real PostgreSQL; need `LIB_PG_URL`, integration also `M24_MIG_DIR`).
- Other modules (M21, M22, M23, M28) are used only through their own functions, only when installed, and never reported as delivered when they are not. Merge after them.
- Open for the next person: frontend (Gemini Neon) per section 4 of the report; notification templates for `activities.event.reminder` and `activities.event.rescheduled`; a hosted-database apply (nothing was applied anywhere real).
- Unrelated, pre-existing, failing on the untouched base: `desk-modules-services` SLA, `financial-intelligence-3b` large refund, `nalanda-seed` leave cluster.
