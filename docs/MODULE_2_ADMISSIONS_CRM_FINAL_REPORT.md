# Module 2 (Admissions and Enquiry CRM): final report

Branch `feat/m02-admissions-crm-claude`, started from `dfc9a2f` (Module 1 final). Backend only. Every check ran on a local PostgreSQL 16 with synthetic data and local test doubles. Nothing touched a hosted database, production, DNS, a CDN or a real message.

Labels: OBSERVED = ran and saw it. UNVERIFIED = could not be run here. EXTERNAL = needs another module or a provider that does not exist yet.

## Verdict: BACKEND PARTIALLY COMPLETE

The whole admissions pipeline is built, enforced in the database and verified locally (OBSERVED). It is "partially" and not "complete" for one honest reason: every edge that belongs to another module (documents, application-fee payments, the student hand-off, message delivery) is a versioned, fail-closed port with no live implementation behind it, because those modules are not in this branch. The data contracts and durable queues are tested; the end-to-end flows across modules are EXTERNAL / UNVERIFIED.

## What was built

| Area | Implemented |
|---|---|
| Enquiries and leads | Lead create with idempotency key, sources and attribution, duplicate detection and resolution, counsellor roster and assignment history (append-only), follow-ups and reminders, call logs (append-only), stage history, Module 1 form and enquiry-outbox intake |
| Application forms | Configurable, versioned forms; published versions are immutable; government-ID field keys refused; select fields need options |
| Applications | Start (one per enquiry), autosave, submit (locks the application, moves the lead on), status transitions with guards, history, cancellation, withdrawal, appeals and corrections through approvals |
| Applicants and family | Applicant and provisional guardian data (one primary guardian rule); guardian data stays provisional until Module 4 verifies it. Family access by a revocable link: 256-bit token, only its SHA-256 stored, sent in a header, one application per link |
| Documents | Per-school checklists, attach by reference (Module 25), verify (verifier is not the uploader), waive (principal); shortlisting is blocked until mandatory documents are verified |
| Assessments | Entrance tests, interviews, assessments, bookings, scorecards, immutable score log; a principal may correct a score only with a reason |
| Selection | Versioned merit policy (weights add up to 100, fixed tie-break list; publisher is not the drafter), merit lists with ranking (only eligible entries ranked), publish freezes the list (publisher is not the generator) |
| Seats | Class, section and campus seat matrix, reservations, capacity, allocation that never exceeds seats, waitlist that promotes only when a seat frees, capacity override by approval |
| Offers | Offer, accept, reject, expiry sweeper (idempotent); acceptance needs the application fee paid or waived |
| Fee | Application fee status set at start from settings; charge create, order reference, verified-payment recording (idempotent per payment reference, amount mismatch refused, a second different reference refused), waiver by approval |
| Hand-off | `sis.admission_handoff.v1` payload (no government ID); durable queue with claim lease and skip-locked, retry with backoff, then dead; completion is idempotent and marks the application and lead enrolled |
| Communication | Durable outbox (`comms.template_send.v1`), claim and result recording |
| Analytics | Dashboard: fees, seats, hand-offs, conversion, leads by stage, source and counsellor, overdue follow-ups, pending approvals and duplicates, applications by status |
| Privacy | Erasure by a principal blanks personal data; call logs and assignments are append-only and erasable only inside the erase routine |
| Governance | Maker-checker approvals (checker is not the requester, single-use consumption) for approve admission, waive fee, override capacity, reinstate application |

## Migration inventory

All additive, none applied to any real database. The numbers 072 to 075 may collide with migrations on other agents' branches; renumber at merge.

| Migration | Contents |
|---|---|
| 20261219000072 | Leads, sources, counsellors, duplicates, assignments, follow-ups, call logs |
| 20261219000073 | Form versions, application counters, applications, guardians, submissions, history, applicant access, approvals |
| 20261219000074 | Document requirements and documents, assessments, bookings, score log, merit policies, lists and entries |
| 20261219000075 | Settings, seat matrix, approval consumption, offers, waitlist, fee charges, hand-offs, comms outbox |

29 new tables, all with row-level security enabled and forced, `tenant_id` and tenant-leading indexes. 59 `admission_*` security-definer functions with `set search_path = ''`, execute granted to `service_role` only. The migrations guard test counts were updated (+29 tables).

## APIs

- Staff: `/api/v1/admissions-crm/[...path]`, 48 endpoints (table in `lib/modules/admissions-crm/routes.ts`), through `tenantRoute` with plugin `admission_crm`. Day-to-day actions need `admissions:manage`; approver actions (publish, allocate, waive, approve, settings, erase, seats) need `admissions:enroll`. The database enforces the role and maker-checker rules again.
- Family: `/api/public/[tenantSlug]/admissions/application` (GET, PUT, POST). Token in `x-applicant-token` header only, same-origin writes, rate limit and a miss limiter, `Referrer-Policy: no-referrer`, plugin gate.
- Cron: `/api/cron/admissions` (bearer `CRON_SECRET`, existing variable): hand-offs, messages, offer expiry, privacy sweep.

## Integration contracts (ports, all fail closed)

| Port | Owner | Contract | State here |
|---|---|---|---|
| Documents | Module 25 | `documents.reference.v1` | no implementation: attach returns 503; quarantined or missing documents refused (422) |
| Payments | Module 11 | `fees.application_fee.v1` | no implementation: charge stays pending, `order: unavailable` |
| Student hand-off | Module 3 | `sis.admission_handoff.v1` | no implementation: hand-off retries, never completes |
| Communication | Module 18 | `comms.template_send.v1` | no implementation: messages retry, never marked sent |
| Guardian verification | Module 4 | provisional data only | M2 stores nothing as verified |
| Website forms | Module 1 | existing form versions and outbox | intake tested in the database suite |

M2 never creates students, payments, messages or files itself. The legacy `convert_application_to_student` is untouched and no adapter to the legacy student system was written.

## Test evidence

| Check | Result |
|---|---|
| Migration replay (71 files) plus all earlier DB suites (2B, attachment and cutover, media closure, 2A.1, Module 1, forms and CRM, domain, analytics) | OBSERVED: all passed |
| Module 2 leads DB suite | OBSERVED: passed |
| Module 2 pipeline DB suite (forms, application, approvals, documents, workflow guards, assessments, merit, seats, waitlist, fees, offers, hand-off, comms, dashboard, erase, RLS and cross-tenant) | OBSERVED: passed |
| Real multi-connection concurrency (`tests/db-real/concurrency-m2.sh`) | OBSERVED: one seat with six parallel offers gives one open offer; parallel start gives one application; one idempotency key gives one lead; one payment reference settles once; distinct references give one accepted; an approval is decided once; one hand-off claimed across six workers and completed once; no message claimed twice |
| TypeScript unit tests (`tests/unit/admissions-crm.test.ts`) | OBSERVED: 30 passed |
| `tsc --noEmit` | OBSERVED: clean |
| ESLint | OBSERVED: 0 errors (13 pre-existing warnings in other files) |
| Full `vitest run` | OBSERVED: 2116 passed, 1 failed |
| The 1 failure: `tests/db/financial-intelligence-3b.test.ts` (large-refund review prompt) | Pre-existing and unrelated: it fails identically on the Module 1 baseline `dfc9a2f` |
| `npm run build` | UNVERIFIED: the sandbox cannot fetch the web fonts (403). Typecheck and lint are clean |
| Live ports (M3, M11, M18, M25, M4) | EXTERNAL / UNVERIFIED |

## Dependencies and open items

- Renumber migrations 072 to 075 if another module takes the same numbers first.
- Owner must apply the four migrations to the real database only after approving; nothing has been applied.
- Implement the four ports when Modules 3, 11, 18 and 25 land (replace `runtimePorts()` in `lib/modules/admissions-crm/runtime.ts`).
- Decide whether to write a legacy student adapter.

## Final SHA

Implementation commit `a61fe8e5a5b11c6a530801f4f52e45bef85ce404`; the branch tip (one small follow-up commit removing a product name from a test) is the frozen head. Run `git rev-parse origin/feat/m02-admissions-crm-claude` for the exact SHA.
