# Module 24 — Events & Activities Backend

## Status

**BACKEND COMPLETE.** Module 24 event workflows, database protections, and integrations are implemented. The repository-wide regression suite still has two unrelated failures noted below; no unrelated modules were changed to address them.

## Implementation

- Extended the existing `school_events`, `event_participations`, and calendar surfaces; no duplicate event or calendar APIs/tables were introduced.
- Added event metadata for academic/cultural calendars, categories, venue, eligibility, organizers, capacity, registration windows, fees, and approvals.
- Added transactional event create/update/approval/scheduling/completion/cancellation operations with append-only approval, activity, and audit history.
- Added student/staff registration, idempotent retries, event-row capacity serialization, waitlists and promotion, registration cancellation, check-in/no-show, and participant reporting.
- Integrated event-specific guardian consent with Module 4 educational-safety consent; consent withdrawal cancels applicable future registrations.
- Added a fail-closed Module 11 fee adapter and payment-settlement handling.
- Routed Module 24 outbox events through the Module 18 domain-event consumer and notification dispatcher. Tenant-scoped notification lookup supplies event/participant context and guardian recipients; event cancellation queues individual notices before registrations are closed.
- Added the Module 25 achievement-certificate adapter for checked-in students after event completion.
- Added tenant-scoped analytics for participation trends, attendance, and capacity utilization, plus paginated participant lists and event reports.
- Applied forced RLS, tenant-scoped foreign keys and policies, restricted grants, role checks, idempotency, and transaction-level capacity protection.
- Test fixtures use synthetic data only. No live services or environment secrets were used.

## Validation

| Check | Result |
|---|---|
| Module 24 database workflow tests | Passed — 8 tests |
| Migration security/source guards + Module 24 database tests | Passed — 225 tests |
| TypeScript (`npm run typecheck`) | Passed |
| ESLint (`npm run lint`) | Passed |
| Full regression suite (`npm test`) | 1,497 passed; 2 failed in unrelated existing areas |

The two full-suite failures reproduce when run directly:

- `tests/desk-modules-services.test.ts`: complaints overdue escalation expectation (`overdue` vs `escalated_to_principal`).
- `tests/db/financial-intelligence-3b.test.ts`: refund review-prompt count expected 1, received 5.

Neither test exercises Module 24 or files changed for this feature. The Module 24 PGlite concurrency test covers concurrent registration attempts, but is not a multi-connection PostgreSQL concurrency test.

## Delivery

Implemented on `feat/m24-events-activities-copilot` in the dedicated worktree. No PR, merge, or deployment was created.
