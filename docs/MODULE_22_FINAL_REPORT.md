# Module 22: Medical and Student Welfare, final report

Branch `feat/m22-medical-welfare-claude`, built on `feat/m21-reception-visitors-claude` (`004c8415`). Backend, database and integrations only (the screens are built separately). Pushed, no PR, not merged, migration not applied anywhere real. Synthetic data only; no real health record was read or written.

## What was found and what was built

**Found (reused, not touched):** the older welfare migration (`student_health_profiles`, `infirmary_visits`, `student_discipline_records`, `student_scholarships`) with `lib/modules/welfare/*` and `/api/v1/welfare/*`. It stores one free-text health row per student and writes straight to tables. Discipline and scholarships are not medical and stay as they are. The old health tables are left alone for the screens that already use them (see "Known limits").

**Built (new, separate from the student profile):** 26 tables, 63 public functions and 32 private helpers in `supabase/migrations/20261222000110_medical_welfare_m22.sql`, a service, and 48 API routes.

| Area | What it does |
| --- | --- |
| Designations | A principal names who is medical staff, counsellor or safeguarding officer, per campus or school-wide. The membership roles have no nurse or counsellor, so this is how those people are recognised. Idempotent, audited, revocable. |
| Profile | Blood group, height, weight, physician, history summary, emergency treatment note. Versioned; a stale write is refused (409). |
| Conditions | Allergy, chronic, disability, dietary, other, with severity, reaction and action plan. Severe or life-threatening ones become an alert automatically. |
| Emergency contacts | A guardian is referenced, never copied. A non-guardian contact needs a name and a phone. |
| Medication | Orders with interval and daily limits; every dose, refusal, miss or hold is an append-only record with an idempotency key. Held when there is no consent, an allergy name matches, it is too soon, the daily limit is reached or there is no unexpired stock. An override needs a written reason and is flagged. Optional witness (a different person). Optional stock deduction, earliest expiry first, never an expired batch. |
| Consent | Guardian consent records (medication, emergency treatment, data sharing, screening, counselling), with dates, revocation, and an optional M25 document as evidence. A guardian can also give or withdraw their own from the portal. |
| Clinic visits | Open, update (versioned), close. Closing with "sent home" or "hospital" tells the guardians, with no clinical detail in the notice. |
| Incidents | Injury, illness, accident, allergic reaction. Anyone who may see the child can report (idempotent by key). A serious incident tells guardians and the medical team at once, once. First aid, guardian called, ambulance, hospital transfer, CPR/AED, review and close are an append-only trail. The reporter sees only status afterwards. |
| Notices | One per guardian per event. In-app for guardians with a login; "no login" is marked for outreach. Guardians can acknowledge. |
| Documents | Links an M25 document to a student (certificate, prescription, vaccination card, report). Listing and opening need medical access and each opening is audited. M25 still decides on downloading the file. |
| Immunization, screening | Vaccine and dose records with due and overdue; screenings with follow-up dates; guardians told on follow-up. |
| Welfare | Referral (anyone who may see the child), referral queue for the right handler only, accept into a case or decline with a reason, case notes (append-only), follow-ups, escalation from counselling to safeguarding, closure. |
| Emergency access | Any active staff member on the child's campus opens the critical card with a reason; 30-minute window; idempotent; 5 new accesses per person per hour; guardians, principal and medical staff are told; the record cannot be edited. |
| Inventory | Supplies, batches, receive, dispense, expiry scan (expired stock is written off with a discard entry), below-reorder flag. |
| Reports | Dashboard counts; reports on visits, incidents, immunization, welfare and inventory; groups under five show as "<5". |
| Access log | Every medical or welfare read or write writes `med_access_log` (who, role, what, which child, whether emergency) and, for changes, `dpdp_audit_logs`. Only principals read the log. |
| Disclosure | Sharing outside the school needs an active data-sharing consent that names the recipient; each disclosure is recorded. |
| Maintenance | Once a day per school: expire stock, mark overdue immunizations, remind staff of follow-ups. |

## Who can do what (for the screen builders)

The routes use one broad staff permission on purpose (`campus_life:read`, plugin `core.campus_life`, which teachers, office staff, principals and parents all hold). The database function decides per call; the screens must not try to repeat the rules, only hide what the API says is not allowed. **No new permission was added.**

| Person | Can | Cannot (API answer) |
| --- | --- | --- |
| Principal, super admin | Read all medical records of the campuses they cover; designate staff; read the access log, emergency list, dashboards and reports; run maintenance; see that a counselling case exists; read and manage safeguarding cases | Write clinical records (403); read counselling notes (403) |
| Medical staff (designated) | Read and write medical records, medication, visits, incidents, documents, immunization, screening, inventory, for their campus | Anything outside their campus (404); welfare cases (404) |
| Counsellor (designated) | Counselling and wellbeing cases, notes, follow-ups, escalate, close; referral queue for counselling | Safeguarding cases (404); medical records (403) |
| Safeguarding officer (designated) | Safeguarding cases and referrals, notes, follow-ups, close | Counselling notes (404); medical records (403) |
| Teacher | Alert card (allergies, action plan, two emergency contacts) for students they teach; report an incident; refer to counselling or safeguarding; see the status of their own reports; emergency access | Full profile, medication, history, documents (403); another class (403); any case (404) |
| Office staff | Report an incident, refer, emergency access, record guardian consent | Read medical records (403) |
| Parent or guardian | Summary of their own verified child (conditions without action plans, active medication, immunizations, recent visit dates), their notices, acknowledge, give or withdraw their own consent | Another child (404); welfare cases and notes (404); documents, history, log (403) |
| Another school, wrong campus | Nothing | 404 (or 403 for the wrong school's own actor) |

Status codes: 403 never says which rule refused. Anything out of the person's scope is 404 so existence is not revealed. 409 is a stale version, a held action or a conflict. 422 is a bad value with a plain reason. 429 is the emergency-access limit.

## API (all under `/api/v1/medical`, tenant and person come from the session)

Staff: `designations` (GET, POST), `dashboard`, `reports?report=`, `access-log`, `maintenance` (POST), `alerts`, `students/[id]/{profile (GET, PUT), conditions, contacts, alert-card, consents, medications, medication-history, documents, screenings, emergency-access, disclosures}`, `consents/[id]/revoke`, `medications/[id]/administer`, `visits`, `visits/[id]` (GET, PATCH), `visits/[id]/close`, `incidents`, `incidents/mine`, `incidents/[id]`, `incidents/[id]/events`, `documents/[id]/open`, `documents/[id]` (DELETE removes the link), `immunizations`, `emergency-access`, `inventory`, `inventory/supplies`, `inventory/supplies/[id]/{receive,dispense}`, `inventory/expiry-scan`.
Welfare: `welfare/referrals` (GET queue, POST refer), `welfare/referrals/mine`, `welfare/referrals/[id]/decline`, `welfare/cases` (GET, POST), `welfare/cases/[id]` (GET, PATCH), `.../notes`, `.../followups`, `.../escalate`, `.../close`.
Parent: `parent/notices`, `parent/notices/[id]/ack`, `parent/students/[id]`, `parent/students/[id]/consents`.

Idempotency: send `idempotency_key` (8 to 100 characters) with `administer`, `emergency-access`, and incident reports. The same key returns the same record (`replay: true`). Updates take `expected_version` and answer 409 when stale.

## Integrations (existing contracts only)
- **M3:** students, guardians, `student_guardians` links, class enrollment and teacher assignment (through M20's `teacher_sees_student`). Nothing is copied into the student profile and the generic student APIs return no medical data.
- **M4:** `private.fam_access_reason` is used when installed: parents see the summary only with a verified, unrestricted link and the `health` grant; notices respect `no_contact`, `no_info_access`, unverified and inactive links. A verified guardian without the health grant is still told that an urgent incident happened (no detail). Without M4 the M3 link is the fallback.
- **M18:** in-app notifications only (`private.notify`). No approved SMS, WhatsApp or push template exists, so none is sent; guardians without a login are marked `no_login` for outreach.
- **M21:** a verified-guardian check for pickup lives in M21. M22 gives staff the emergency card and notifies guardians; the handover itself stays in M21. No change to M21 was made.
- **M25:** `public.documents` is the file store; M22 keeps the link (`m25:doc:<id>`) and who may see it.
- **M27:** every change and sensitive read writes `dpdp_audit_logs`.
- **M28:** every call resolves the child's campus and checks the caller's campus scope.

## Tests (PASS, FAIL, NOT RUN, EXTERNALLY UNVERIFIED)
| Check | Result |
| --- | --- |
| PGlite `tests/db/medical-m22.test.ts` (the ten areas, 41 tests) | PASS |
| Service and route contract `tests/medical-service.test.ts` (6) | PASS |
| Real PostgreSQL 17, separate connections, migration replay and 9 races `tests/db/medical-m22-concurrency.pg.test.ts` | PASS |
| Real PostgreSQL 17 with the real M4 migrations `tests/db/medical-m22-module4.pg.test.ts` (4) | PASS (needs `M04_MIGRATIONS_DIR`) |
| Security tests (`tests/security`, table list updated to 296 scoped tables) | PASS |
| `tsc --noEmit`, ESLint on the new files | PASS |
| Migration version check | PASS (84 versions, 0 problems) |
| `next build` (with the two scratch edits reverted afterwards) | PASS |
| Full suite | 6 baseline failures only (`desk-modules-services` SLA, `demo/nalanda-seed` scanner, `hero-studio`, `site-nonce-navigation`, `site-phone-header` x2); none touches M22 |
| Browser click-through | NOT RUN (no screens in this module) |
| Real SMS, WhatsApp, push or email to guardians | NOT BUILT, EXTERNALLY UNVERIFIED (in-app only) |
| Hosted Supabase, production data | NOT RUN (not allowed) |

The ten areas and where they are proved: 1 profile (PGlite "1."), 2 alerts (PGlite "2."), 3 clinic visit ("3."), 4 medication ("4." and the PG17 dose race), 5 incident and guardian notice ("5." and the PG17 incident race), 6 documents ("6."), 7 welfare ("7."), 8 emergency access and audit ("8." and PG17 emergency races), 9 wrong teacher, guardian, campus ("9."), 10 school isolation and concurrent edits ("10." and PG17 edit race).

## Known limits (stated plainly)
- The older `student_health_profiles` and `infirmary_visits` tables are still readable by their old rules (office roles, and a guardian by the older link check). They are not part of M22; moving the existing screens onto the new functions and retiring those tables is a follow-up.
- Notices are in-app. No text message, WhatsApp or push goes out.
- M25 decides whether a linked file's bytes can be downloaded; M22 only decides whether the person may see the link.
- Allergy checks match by name (a medication name containing an allergy name, or the reverse). A pharmacist-grade drug-class check is out of scope; the nurse's override is recorded.
- The emergency card is read-only and time-limited by design; there is no "extend" function, a new reason opens a new window.
- Retention and erasure of medical records (DPDP) follow the school's policy and are not automated here.
- Not done: the M4 contact-change frontend (`feat/m04-contact-change-frontend-claude`) was interrupted for this module; nothing from it is pushed.

## Next module
M23: Facilities and Maintenance.
