# Module 38: Campus Helpdesk & Service Desk: Final Report

Branch `feat/m38-campus-helpdesk-service-desk-claude`, built on Module 37 (`62bec8886b2b976437506420d0a3f6b28ab01f88`). Final commit: **the tip of this branch (a commit cannot contain its own hash; the SHA is in the hand-off message)**. Backend only (database, service layer, API routes, cron, tests, this report). No screens were built: Gemini Neon builds them from section 12. No pull request, merge, deployment or hosted migration has been made, and the migration has not been applied anywhere real.

## 1. What this module is, and is not

Module 38 is the school's **cross-department service desk**. It owns the ticket lifecycle, the service catalogue, queues, teams and assignment, SLA and escalation, ticket conversation, attachments (through M25), approvals, a knowledge base, references to records other modules own, reports and the audit trail.

It is **not**:
- The facilities work-order system (M23 owns work orders; a ticket only points at one).
- The IT asset and repair system (M36 owns assets and repair tickets; a ticket only points at one).
- Transport (M15), reception and visitors (M21), medical records (M22), safeguarding (M34), extended day (M35), delivery (M18), workflow (M29) or integrations (M30).
- An **email-ingestion** system. No mailbox is read. Ticket sources are `portal`, `staff_entered`, `phone` and `walk_in`. `module_link` and email are refused. (M30 provides no inbound-email connection kind.)
- A medical or safeguarding channel. Text that looks like a safeguarding disclosure or medical detail is refused with a pointer to the proper channel, and M22 and M34 records can never be linked.
- Connected to M26 (the report builder). It has its own aggregate report functions, which carry no ticket text.

## 2. Reuse versus added

| Reused (read or call only) | Added by M38 |
|---|---|
| M13 staff identity (`staff_profiles`, memberships) | 27 `hdk_*` tables, 74 public and 63 private functions |
| M27/M28 campus scope (`campus_scope_state`) | Its own duty table (no new RBAC roles) |
| M3/M4 students, guardians, `student_guardians` (requester kind and child ownership) | Ticket state machine in the database |
| M25 `documents` (attachments by reference) | SLA engine, business-minute calendars, sweep |
| M18 in-app notices (`private.notify`; queued is not delivered) | Service catalogue and declarative forms |
| M29 domain events (`emit_domain_event`, payload `{id}` only) | Knowledge base with maker-checker |
| M23 `fac_requests.desk_ticket_id`, M36 `itm_assets` / `itm_tickets`, M17 `vendors` / `fixed_assets`, M15 `transport_routes`, M37 `cmp_obligations` / `cmp_findings` (read for pointers) | Cron `/api/cron/helpdesk` |

## 3. Tables (school scoped, row level security enabled and forced, service role only, anon and signed-in callers have no table privilege)

Migration: `supabase/migrations/20261230000240_campus_helpdesk_service_desk_m38.sql` (sorts after M37 `20261230000230` and Neon's M35 `20261230000220`).

| Table | Purpose |
|---|---|
| `hdk_duties` | Helpdesk duties the school gives (admin, service manager, campus manager, queue manager, agent, specialist, auditor, document reviewer) |
| `hdk_audit` | Append-only audit of every change, read of a restricted file, refusal and export |
| `hdk_counters` | Per-school, per-year ticket number counter (`HD-YYYY-00001`) |
| `hdk_categories` | Two-level category tree with a family (it, facilities, transport, administration, library, finance, hr, academic, cafeteria_hostel, general) |
| `hdk_calendars` | Business-hours calendars (work days, start and end minute, default flag, optional campus) |
| `hdk_holidays` | Calendar holidays (SLA clocks skip them) |
| `hdk_sla_policies` | SLA policies |
| `hdk_sla_targets` | Per-priority first-response and resolution targets, with at-risk percentage and pause rules |
| `hdk_teams` | Support teams (school level or one campus) |
| `hdk_team_members` | Team members with role (lead or member) and an availability switch |
| `hdk_queues` | Queues: a team, an assignment mode (manual or least loaded) and a per-agent cap |
| `hdk_services` | The service catalogue: a declarative form schema (data, never code), eligibility by requester kind, approval flag, SLA policy |
| `hdk_service_campuses` | Campus availability of a service |
| `hdk_tickets` | The ticket. Version-checked, state-machine guarded, never deleted, SLA snapshot frozen at creation |
| `hdk_events` | Append-only ticket timeline (status, assigned, triaged, escalated, reminder, ...) |
| `hdk_messages` | Append-only conversation: requester-visible replies, requester replies, clarifications, internal notes, handovers |
| `hdk_attachments` | References to M25 documents with visibility (requester or internal) and classification (attachment, evidence, resolution, restricted) |
| `hdk_assignments` | Append-only assignment history |
| `hdk_escalations` | Append-only escalation history (stage 1 at risk, 2 breached, 3 far overdue, or manual), unique per ticket, cause and cycle |
| `hdk_sla_events` | Append-only SLA history (paused, resumed, recalculated, restarted, at risk, breached), once per ticket and cycle |
| `hdk_approvals` | Approval requests and decisions (maker and checker are different people; a decision is final) |
| `hdk_refs` | Pointers to M23, M36, M17, M15 and M37 records (module and type allow-list; M22 and M34 refused) |
| `hdk_ratings` | Append-only requester satisfaction rating, once per ticket |
| `hdk_articles` | Knowledge-base articles (draft, in review, published, archived) |
| `hdk_article_versions` | Append-only article version snapshots (readers see the last published one) |
| `hdk_article_docs` | Documents backing an article (general school documents shared with the office only) |
| `hdk_article_feedback` | Useful or not, one per person per article |

Append-only (update, delete and truncate rejected): `hdk_audit`, `hdk_events`, `hdk_messages`, `hdk_assignments`, `hdk_escalations`, `hdk_sla_events`, `hdk_article_versions`, `hdk_ratings`. Guarded by triggers: `hdk_tickets` (no delete, identity fields immutable, legal transitions only, a recorded SLA result is never rewritten), `hdk_approvals` (a decision is final), `hdk_attachments`, `hdk_refs`, `hdk_articles`.

## 4. Duties and the permission matrix

Access is **never implied**. A principal, administrator or teacher gets no helpdesk access from their role. Duties are given only by a principal or super admin (`hdk_duty_assign_v1`). The giver cannot give themselves `helpdesk_admin`, `service_manager`, `campus_manager` or `document_reviewer` (denied and audited). Only active school staff can hold a duty. Campus-scoped duties apply to one campus and are checked against M28 campus scope.

| Capability | helpdesk_admin | service_manager | campus_manager | queue_manager | agent | specialist | auditor | document_reviewer |
|---|---|---|---|---|---|---|---|---|
| View all tickets in scope | yes | yes | yes | | | | yes | |
| View queue | yes | yes | yes | yes | yes | | | |
| Work tickets (reply, note, status, resolve) | yes | yes | yes | yes | yes | yes (assigned only) | | |
| Triage, raise on behalf of someone | yes | yes | yes | yes | yes | | | |
| Assign, escalate | yes | yes | yes | yes | | | | |
| Catalogue, SLA policies, export reports, publish articles | yes | yes | | | | | | |
| Teams and queues | yes | yes | yes | yes | | | | |
| Approve (never one's own request) | yes | yes | yes | | | | | |
| Reports | yes | yes | yes | yes | | | yes | |
| Write knowledge-base articles | yes | yes | yes | yes | yes | yes | | |
| Read the audit trail | yes | | | | | | yes | |
| Open restricted attachments | yes | | | | | | | yes |

**Requester** is not a duty. It comes from school records: `staff` (an active membership that is not parent, student or alumni), `guardian` (`guardians.user_id`, linked to children by M4 `student_guardians`) or `student` (`students.user_id`, active). A requester sees only tickets they requested or created, in a view with no queue, assignee, SLA internals, escalation, internal notes or staff fields. **Another guardian of the same child cannot see the ticket.**

## 5. Ticket lifecycle

Statuses: `new`, `submitted`, `acknowledged`, `triaged`, `assigned`, `in_progress`, `awaiting_requester`, `awaiting_third_party`, `resolved`, `closed`, `reopened`, `cancelled`.

- A ticket is `submitted` when it routes to a queue, `new` when no queue could be found.
- Acknowledge, triage, assign (or take), then work. Resolve needs a resolution code and summary. A requester closes a resolved ticket; the sweep closes a resolved ticket nobody reopened for **7 days**.
- Reopen needs a reason and is allowed from `resolved`, or from `closed` within **14 days**. A reopen starts a new SLA cycle.
- `cancelled` is terminal. A requester can cancel before work starts; after that staff cancel. A duplicate is cancelled and linked to the original (no chains, no loops).
- An approval that is pending blocks `in_progress`, `resolved` and `closed`; a rejected approval cancels the ticket with the reason.
- Illegal transitions are rejected in the functions **and by a database trigger** (a direct SQL update is refused). History is kept; a ticket cannot be deleted.
- Every change takes an `expected_version`. A stale version is HTTP 409.

## 6. SLA behaviour

- Each ticket takes an **SLA snapshot** of its policy targets when created. Editing a policy never rewrites a running ticket. Only an explicit `hdk_sla_recalc_v1` by an SLA-duty holder (admin or service manager) recomputes, with a required reason, and it is recorded in `hdk_sla_events`.
- Times are in **business minutes** on a calendar: campus calendar, then policy calendar, then default calendar, then 24x7. Zone Asia/Kolkata, with holidays.
- **First response** is the first requester-visible staff reply or clarification. An acknowledgement is not a response.
- The clock **pauses** while awaiting the requester (and awaiting a third party if the policy says so) and resumes with the paused minutes added back.
- State is derived at read time: `on_track`, `at_risk` (past `at_risk_pct` of the span), `breached`, `paused`, `met`.
- A recorded `fr_result` or `res_result` (`met` or `breached`) is **never rewritten**, not by recalculation and not by a direct update (a reopen clears only the resolution result and restarts the clock).
- **Escalation stages**: 1 at risk, 2 breached, 3 far overdue (twice the target), plus manual escalation (managers, up to level 3). Each stage is recorded once per ticket and cycle and sends one generic in-app notice to the right duty holders.
- **Sweep** `hdk_sweep_v1(tenant)` / `hdk_sweep_all_v1()` via `GET /api/cron/helpdesk` (cron-secret protected). **Recommended frequency: every 15 minutes** (`*/15 * * * *`; row added to `docs/DEPLOY_MILESWEB.md`). It records breaches and at-risk marks once, escalates once per stage, closes stale resolved tickets, sends one reminder after 3 days awaiting the requester, and archives closed and cancelled tickets after 365 days. It is idempotent and safe to run twice at once (tested with 8 simultaneous runs). It assigns, resolves, approves and cancels nothing on anyone's behalf.

## 7. Conversation, attachments, approvals, knowledge base

- **Messages**: `reply` and `clarification` (staff to requester, queue a generic notice; a clarification moves the ticket to awaiting requester), `requester_reply` (requester only), `internal_note` and `handover` (staff only, never shown to a requester, mentions limited to staff). Text screening refuses secret shapes, safeguarding-disclosure language and medical detail everywhere text is accepted.
- **Attachments** are references to M25 documents. Student, staff and medical/identity/transfer/HR documents are refused. A requester can attach only their own ordinary files. `restricted` files are visible only to a document reviewer or admin; opening one goes through the ticket (`hdk_attachment_document_v1`), is logged, and a refusal is audited and returned as a plain 403. M25 still applies its own rules when the file is fetched.
- **Approvals** (maker-checker): the decider cannot be the requester, the creator or the person who asked for the approval (denied and audited). A decision is final. M29 has no helpdesk adapter, so approvals are M38's own and emit opaque events only.
- **Knowledge base**: kinds faq, guide, troubleshooting; audience `requester` (every requester kind) or `staff`. Author submits, a *different* person reviews (denied and audited otherwise). Readers see the **last published version snapshot**, so editing a published article keeps the published text live until republish. Suggestions while writing a ticket use the published snapshot only. Feedback is one per person.

## 8. Cross-module contracts (status, honestly)

| Module | What exists | Status |
|---|---|---|
| **M23 Facilities** | `hdk_ref_add_v1` links a `fac_request` or `fac_location`. The back-reference to `fac_requests.desk_ticket_id` is reported as `matches`, `not_set` or `other_ticket`. M23 owns `desk_ticket_id` and the work order. The linked request's status is shown read-only and **never resolves the ticket**. `hdk_ticket_lookup_v1` is a minimal, text-free contract (`id, ticket_no, status, priority, campus_id, closed`) M23 can use to validate a `desk_ticket_id`. `hdk_refs_for_v1` is the reverse lookup. | Contract built and tested on PGlite. M23 does **not** yet call the lookup. |
| **M36 IT assets** | Links `itm_asset` and `itm_ticket`; the asset's operational status is shown read-only. | M36 has no `desk_ticket_id` column and does not call the lookup. **M36 needs to adopt the lookup** before it can validate a ticket id. |
| **M17 / M15 / M37** | Pointers only (`vendor`, `fixed_asset`, `transport_route`, `cmp_obligation`, `cmp_finding`). | Built. |
| **M22 medical, M34 safeguarding** | **Refused outright.** No link, no text, no attachment, no event. A disclosure keyword screen points the person to the right channel. | Protected. Keyword screens are a safety net, not a classifier. |
| **M21 reception, M35 extended day** | Not present in this lineage, so there is no contract. Anything other than the allow-list is refused as "no contract". | Not integrated. |
| **M18 delivery** | In-app notices through `private.notify`; queued is **not** delivered. No email, SMS or WhatsApp. | In-app only. |
| **M29 workflow** | No helpdesk adapter exists. Domain events `helpdesk.ticket.created, .assigned, .updated, .escalated, .resolved, .closed` carry `{id}` only. | Events only. |
| **M26 reports** | Not integrated. M38 has 14 aggregate report kinds with no ticket text. | Own reports. |
| **M30 integrations** | No inbound email or helpdesk connection kind exists. | **No email ingestion.** |

## 9. Reports and audit

Report kinds (`GET /reports?kind=`): volume, open, unassigned, sla_response, sla_resolution, breached, escalations, resolution_time, reopened, queue_workload, agent_workload, satisfaction, service_performance, trends. Counts and rates only; every response says `contains_ticket_text: false`. Scope follows the person's campus. Export is for administrators and service managers only and is logged. The audit trail (`GET /audit-trail`) is for admins and auditors and cannot be changed.

## 10. Security posture

- Identity comes from the session. A request body cannot name another school, actor or decider (strict schemas).
- Every function is `security definer`, `search_path = ''`, closed to `anon` and `authenticated`, open to `service_role` only. Every table has RLS enabled and forced.
- A refused decision is HTTP 403 with no reason in the message; the reason is in the audit trail.
- Not-visible and not-found look the same (404), so a ticket id is not an oracle.
- Idempotency: ticket creation by key (advisory lock), approvals, ratings, refs and attachments replay safely.
- No ticket text, name or student detail appears in a notice, event or report.

## 11. Logs and notices

Audit rows go to `hdk_audit` (never to console). Notices are generic in-app text via M18 (title only, no ticket content). Events carry only an id.

## 12. Handover for Gemini Neon (no screens were built)

Base path `/api/v1/helpdesk`. Every route needs a signed-in school member (`notifications:read` and `portal:read` are the door); the database decides what each person sees, so **the screens must tolerate a 403 or 404 anywhere** and must never infer permission from a role name. Request bodies are strict (unknown fields are a 422). Mutations on a ticket send `expected_version`; a 409 means reload. Ticket creation sends an `idempotency_key` (generate once per form and reuse on retry).

### 12.1 Routes

| Method | Route | Function | Who gets through |
|---|---|---|---|
| GET | `/duties` | `hdk_duty_list_v1` | principal/super admin, helpdesk admin, auditor |
| POST | `/duties` | `hdk_duty_assign_v1` | principal/super admin only; no self-grant of admin duties |
| GET | `/duties/me` | `hdk_my_duties_v1` | any member (own duties, teams and requester kind) |
| DELETE | `/duties/[id]` | `hdk_duty_end_v1` | principal/super admin |
| GET | `/dashboard` | `hdk_dashboard_v1` | any member; counts limited to what the person may see |
| GET | `/categories` | `hdk_categories_v1` | any member |
| POST | `/categories` | `hdk_category_create_v1` | helpdesk admin, service-desk manager (school-wide) |
| PATCH | `/categories/[id]` | `hdk_category_update_v1` | helpdesk admin, service-desk manager |
| GET | `/calendars` | `hdk_calendars_v1` | managers and auditor |
| POST | `/calendars` | `hdk_calendar_create_v1` | helpdesk admin, service-desk manager |
| PATCH | `/calendars/[id]` | `hdk_calendar_update_v1` | helpdesk admin, service-desk manager |
| GET | `/sla-policies` | `hdk_sla_policies_v1` | managers, queue managers and auditor |
| POST | `/sla-policies` | `hdk_sla_policy_create_v1` | helpdesk admin, service-desk manager |
| PATCH | `/sla-policies/[id]` | `hdk_sla_policy_update_v1` | helpdesk admin, service-desk manager; applies to new tickets only |
| GET | `/teams` | `hdk_teams_v1` | any helpdesk duty holder (campus-limited) |
| POST | `/teams` | `hdk_team_create_v1` | admin, service manager, campus manager (own campus), queue manager (own campus) |
| PATCH | `/teams/[id]` | `hdk_team_update_v1` | as team create |
| PUT | `/teams/[id]/members` | `hdk_team_member_set_v1` | admin, service manager, campus manager, or the team's own lead (queue manager) |
| PUT | `/availability` | `hdk_availability_v1` | a team member (their own availability) |
| GET | `/queues` | `hdk_queues_v1` | any helpdesk duty holder (campus-limited) |
| POST | `/queues` | `hdk_queue_create_v1` | as team create |
| PATCH | `/queues/[id]` | `hdk_queue_update_v1` | as team create |
| GET | `/services` | `hdk_services_v1` | any member: managers see all, others see active, visible, eligible services |
| POST | `/services` | `hdk_service_create_v1` | helpdesk admin, service-desk manager |
| GET | `/services/[id]` | `hdk_service_get_v1` | as services list |
| PATCH | `/services/[id]` | `hdk_service_update_v1` | helpdesk admin, service-desk manager |
| POST | `/services/[id]/retire` | `hdk_service_retire_v1` | helpdesk admin, service-desk manager |
| GET | `/tickets` | `hdk_tickets_v1` | any member: their own requests; staff also the tickets their duty and queue reach |
| POST | `/tickets` | `hdk_ticket_create_v1` | any eligible requester; agents may raise on behalf of someone else |
| GET | `/tickets/[id]` | `hdk_ticket_get_v1` | the requester (requester view) or staff who reach it (full view) |
| GET | `/tickets/[id]/lookup` | `hdk_ticket_lookup_v1` | staff who reach the ticket; minimal, text-free (for M23 and M31 to check a desk_ticket_id) |
| POST | `/tickets/[id]/acknowledge` | `hdk_ticket_acknowledge_v1` | the assignee or an agent who works the queue |
| POST | `/tickets/[id]/triage` | `hdk_ticket_triage_v1` | agents with triage duty who reach the ticket |
| POST | `/tickets/[id]/assign` | `hdk_ticket_assign_v1` | admin, service manager, campus manager, queue manager (assignee must be in scope) |
| POST | `/tickets/[id]/take` | `hdk_ticket_take_v1` | a team member of the ticket's queue, for an unassigned ticket |
| POST | `/tickets/[id]/status` | `hdk_ticket_status_v1` | the assignee, or an assigner |
| POST | `/tickets/[id]/resolve` | `hdk_ticket_resolve_v1` | the assignee, or an assigner |
| POST | `/tickets/[id]/close` | `hdk_ticket_close_v1` | the requester (confirm) or an assigner |
| POST | `/tickets/[id]/reopen` | `hdk_ticket_reopen_v1` | the requester (closed within 14 days) or an agent |
| POST | `/tickets/[id]/cancel` | `hdk_ticket_cancel_v1` | the requester before work starts, or a triager |
| POST | `/tickets/[id]/duplicate` | `hdk_ticket_duplicate_v1` | agents with triage duty |
| POST | `/tickets/[id]/rating` | `hdk_rating_submit_v1` | the requester only, after resolution |
| POST | `/tickets/[id]/escalate` | `hdk_escalate_v1` | admin, service manager, campus manager, queue manager |
| POST | `/tickets/[id]/sla/recalculate` | `hdk_sla_recalc_v1` | helpdesk admin, service-desk manager (school-wide) |
| GET | `/tickets/[id]/messages` | `hdk_messages_v1` | requester (requester-visible messages only) or staff |
| POST | `/tickets/[id]/messages` | `hdk_message_add_v1` | requester (own reply), or staff: reply, clarification, internal note, handover |
| GET | `/tickets/[id]/attachments` | `hdk_attachments_v1` | requester (requester-visible) or staff (restricted ones only for document reviewers) |
| POST | `/tickets/[id]/attachments` | `hdk_attachment_add_v1` | requester (ordinary files) or staff |
| GET | `/tickets/[id]/attachments/[aid]/document` | `hdk_attachment_document_v1` | anyone who may see that attachment; the read is logged |
| DELETE | `/tickets/[id]/attachments/[aid]` | `hdk_attachment_remove_v1` | the person who added it, or an assigner |
| POST | `/tickets/[id]/approvals` | `hdk_approval_request_v1` | the assignee, or an assigner |
| GET | `/approvals` | `hdk_approvals_v1` | admin, service manager, campus manager, auditor |
| POST | `/approvals/[id]/decision` | `hdk_approval_decide_v1` | approver who is not the requester, creator or approval requester |
| GET | `/tickets/[id]/refs` | `hdk_refs_v1` | staff who reach the ticket |
| POST | `/tickets/[id]/refs` | `hdk_ref_add_v1` | staff who work the ticket; M22 and M34 are refused |
| DELETE | `/refs/[id]` | `hdk_ref_end_v1` | staff who work the ticket |
| GET | `/refs/lookup` | `hdk_refs_for_v1` | helpdesk duty holders; ticket number and state only |
| GET | `/sla/overview` | `hdk_sla_overview_v1` | managers, queue managers, agents (what they reach) |
| GET | `/escalations` | `hdk_escalations_v1` | managers, queue managers, auditor |
| GET | `/articles` | `hdk_articles_v1` | any member: published articles for their audience |
| POST | `/articles` | `hdk_article_create_v1` | agents and managers |
| GET | `/articles/suggest` | `hdk_kb_suggest_v1` | any member; top five published articles |
| GET | `/articles/[id]` | `hdk_article_get_v1` | readers of that audience; drafts only for the author and managers |
| PATCH | `/articles/[id]` | `hdk_article_update_v1` | the author or a manager |
| POST | `/articles/[id]/submit` | `hdk_article_submit_v1` | the author or a manager |
| POST | `/articles/[id]/review` | `hdk_article_review_v1` | helpdesk admin or service manager who is not the author |
| POST | `/articles/[id]/archive` | `hdk_article_archive_v1` | helpdesk admin, service-desk manager |
| POST | `/articles/[id]/feedback` | `hdk_article_feedback_v1` | any reader of a published article |
| GET | `/articles/[id]/stats` | `hdk_article_stats_v1` | agents and managers |
| POST | `/articles/[id]/documents` | `hdk_article_doc_add_v1` | the author or a manager |
| GET | `/reports` | `hdk_report_v1` | report holders (campus-limited); export for admin and service manager |
| GET | `/audit-trail` | `hdk_audit_v1` | helpdesk admin, auditor |

Plus `GET /api/cron/helpdesk` (cron secret only; not for screens).

### 12.2 Screens to build

**Requester portal (staff, guardian, student)**: service catalogue (grouped by category; show only what `/services` returns; render the declarative `form_schema`: types text, longtext, number, date, boolean, select, with `required`, `max_length`, `options`); article suggestions while typing (`/articles/suggest`); new-ticket form (campus, service, subject, description, form data, optional child for guardians and students); my tickets list (`/tickets?mine=true`); ticket page (status, public timeline, requester-visible conversation, reply box, attachments, cancel while allowed, reopen with a reason, close, rate once after resolution, approval pending banner). Show `assigned: true/false`, never an assignee.

**Agent workspace**: queue and my-work lists with filters (status, queue, priority, assignee, unassigned, SLA state); ticket workbench (staff view with SLA state, timeline, internal notes tab, handover, attachments with classification, references, approvals, escalation and assignment history); actions: acknowledge, triage, take, assign, set waiting status, resolve, close, reopen, cancel, mark duplicate, link a record, request approval, escalate.

**Manager / admin**: dashboard (`/dashboard`), SLA overview (`/sla/overview`), escalations, reports and export, duties, categories, calendars with holidays, SLA policies and targets, teams and members, queues, services with a form-schema editor (data only: never allow script or HTML), article review queue, audit trail (admins and auditors).

**Document reviewer**: restricted attachment access goes through `/tickets/{id}/attachments/{aid}/document` (returns the M25 document id; fetch the file through M25).

### 12.3 States to cover
Loading, empty, no-access (403), not-found (404), stale version (409, offer reload), validation (422, show field errors), duplicate idempotency key (409), text refused (422: tell the person to use the proper channel for safeguarding or medical matters; never echo their text), paused SLA, at-risk, breached, awaiting requester, approval pending, approval rejected (cancelled).

### 12.4 Rules for the screens
- Never show queue, assignee, SLA internals or internal notes to a requester: the API does not send them, so do not build placeholders for them.
- Never display a linked M23 or M36 record's status as the ticket's status. It is a read-only hint.
- Do not offer an email address, a "reply by email" or an inbound-mail setting: it does not exist.
- A notice means *queued*, not *delivered*. Say "we have notified", never "delivered".
- Do not offer M22 or M34 linking, and do not invite medical or safeguarding detail into any field.
- General helpdesk versus specialist workflows: a facilities fault or an IT repair is **worked in M23 or M36**; the helpdesk ticket is the requester's single point of contact and links to it.

### 12.5 Limitations (documented, not worked around)
M23 and M36 do not yet call `hdk_ticket_lookup_v1`; M36 has no `desk_ticket_id`; M21 and M35 have no contract; no email ingestion; no M29 adapter; no M26 integration; no delivery beyond in-app; keyword screens are not a classifier; the knowledge-base search matches words only (no ranking model); one SLA policy per service; calendar zone is fixed to Asia/Kolkata.

## 13. Functions

74 public functions (service role only): `hdk_approval_decide_v1`, `hdk_approval_request_v1`, `hdk_approvals_v1`, `hdk_article_archive_v1`, `hdk_article_create_v1`, `hdk_article_doc_add_v1`, `hdk_article_feedback_v1`, `hdk_article_get_v1`, `hdk_article_review_v1`, `hdk_article_stats_v1`, `hdk_article_submit_v1`, `hdk_article_update_v1`, `hdk_articles_v1`, `hdk_attachment_add_v1`, `hdk_attachment_document_v1`, `hdk_attachment_remove_v1`, `hdk_attachments_v1`, `hdk_audit_v1`, `hdk_availability_v1`, `hdk_calendar_create_v1`, `hdk_calendar_update_v1`, `hdk_calendars_v1`, `hdk_categories_v1`, `hdk_category_create_v1`, `hdk_category_update_v1`, `hdk_dashboard_v1`, `hdk_duty_assign_v1`, `hdk_duty_end_v1`, `hdk_duty_list_v1`, `hdk_escalate_v1`, `hdk_escalations_v1`, `hdk_kb_suggest_v1`, `hdk_message_add_v1`, `hdk_messages_v1`, `hdk_my_duties_v1`, `hdk_queue_create_v1`, `hdk_queue_update_v1`, `hdk_queues_v1`, `hdk_rating_submit_v1`, `hdk_ref_add_v1`, `hdk_ref_end_v1`, `hdk_refs_for_v1`, `hdk_refs_v1`, `hdk_report_v1`, `hdk_service_create_v1`, `hdk_service_get_v1`, `hdk_service_retire_v1`, `hdk_service_update_v1`, `hdk_services_v1`, `hdk_sla_overview_v1`, `hdk_sla_policies_v1`, `hdk_sla_policy_create_v1`, `hdk_sla_policy_update_v1`, `hdk_sla_recalc_v1`, `hdk_sweep_all_v1`, `hdk_sweep_v1`, `hdk_team_create_v1`, `hdk_team_member_set_v1`, `hdk_team_update_v1`, `hdk_teams_v1`, `hdk_ticket_acknowledge_v1`, `hdk_ticket_assign_v1`, `hdk_ticket_cancel_v1`, `hdk_ticket_close_v1`, `hdk_ticket_create_v1`, `hdk_ticket_duplicate_v1`, `hdk_ticket_get_v1`, `hdk_ticket_lookup_v1`, `hdk_ticket_reopen_v1`, `hdk_ticket_resolve_v1`, `hdk_ticket_status_v1`, `hdk_ticket_take_v1`, `hdk_ticket_triage_v1`, `hdk_tickets_v1`.

63 private helper functions (not callable by any client role).

## 14. Tests and results (all run on this branch)

Status words: PASS = ran and passed on this branch. EXTERNALLY UNVERIFIED = cannot be checked from here.

| Check | Command | Result |
|---|---|---|
| Database and lifecycle (PGlite, 15 groups) | `npx vitest run tests/db/campus-helpdesk-m38.test.ts` | **PASS** 68 of 68 |
| Unit (identity from session, strict shapes, 403 mapping, route scan, cron 401) | `npx vitest run tests/unit/campus-helpdesk-m38.test.ts` | **PASS** 10 of 10 |
| Real PostgreSQL 17, 8 separate connections (lock-down, append-only, idempotent create, distinct numbers, take race, assign race, status race, approval race, concurrent sweep) | `LIB_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run tests/db/campus-helpdesk-m38-concurrency.pg.test.ts` (a disposable local server I started and stopped; not the user's PostgreSQL) | **PASS** 8 of 8 |
| Migration guard (27 new tables, scoped count 494 to 521) | `npx vitest run tests/security/migrations-guard.test.ts` | **PASS** 549 of 549 |
| Migration versions | `node scripts/check-migration-versions.mjs` | **PASS** 96 distinct, 0 problems |
| TypeScript | `npx tsc --noEmit` | **PASS** no output |
| ESLint, no warnings allowed | `npx eslint --max-warnings 0` on the new library, routes, cron and three test files | **PASS** |
| Production build | `npx next build` (with a temporary Turbopack root for the shared worktree layout, reverted afterwards; `next.config.ts` is unchanged in the commit) | **PASS** exit 0, all helpdesk routes listed |
| Full suite | `npx vitest run` | 5 failed, 3768 passed, 183 skipped (24 files skipped: the real-PostgreSQL files, which need `LIB_PG_URL`) |

**Full-suite failures are all the known baseline, none from M38:** `desk-modules-services` (SLA overdue), `hero-studio`, `site-nonce-navigation`, and two in `site-phone-header`. A sixth baseline failure, `financial-intelligence-3b` "flags a large refund", did not fail in this run (it failed identically on the untouched M36 and M37 bases earlier, so it is time-dependent). No M38 test fails.

What the PGlite tests cover: duties never implied and self-grant denied and audited; form schemas refuse scripts; per-kind and per-campus service visibility; ticket numbers, idempotent replay, form validation, guardian-to-child ownership, on-behalf attribution; secret, safeguarding and medical text refused; the full lifecycle and illegal direct updates refused by the database; assignment scope, team, stale version and the least-loaded cap; requester isolation (other guardian of the same child, other family, student, staff, other school); internal notes never reach a requester; business-minute calendars, pause and resume, snapshot not rewritten by policy edits, recalculation recorded, recorded results never rewritten, sweep once-only and concurrent, escalation stages, reminder, auto-close, archive; maker-checker on approvals and articles; attachment refusals, restricted files, logged reads and the audited refusal; M23 and M36 references, M22 and M34 refused; knowledge-base lifecycle and published snapshot; 14 report kinds with no ticket text, campus scoping, export; audit access and append-only; event payloads with an id only; lock-down of 27 tables and 74 functions.

Bugs found by these tests and fixed before commit: self-grant check ran after the staff check; the sweep updated an append-only table; a restricted-file refusal raised an error that rolled back its own audit row (now returns a denied result, audited, HTTP 403); the M36 asset status column name; published articles stopped being readable once edited; feedback and suggestions used the same status test; child tables lacked the tenants reference and a tenant-leading index the migration guard requires.


## 15. Externally unverified

- The migration has **not been applied to any hosted or staging database**. It was replayed on PGlite and on a local PostgreSQL 17 server only.
- No real notification, email, SMS or provider was contacted. M18 notices are queued rows only.
- No browser or screen testing (no screens exist).
- The cron schedule has not been installed on the host.
- Behaviour with M23, M36 and M25 in a deployed environment is verified only against their migrations on a test database.
- The text screens (secrets, safeguarding, medical) are keyword safety nets and have not been reviewed by the school's safeguarding lead.

## 16. Open items before use

- Apply the migration to staging; add the cron line (`*/15 * * * *`).
- Give the first `helpdesk_admin` and `service_manager` duties to two different people other than the principal.
- Create categories, a default calendar, SLA policies, teams, queues and services (nothing is seeded).
- Ask M23 to call `hdk_ticket_lookup_v1` when setting `desk_ticket_id`, and ask M36 for a `desk_ticket_id` or the same lookup.
- Decide the school's retention and archive policy (the sweep archives finished tickets after 365 days and deletes nothing).
- Gemini Neon builds the screens from section 12.
