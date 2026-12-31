import { z } from "zod";

/**
 * Request shapes for the Module 38 routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act.
 * Nothing here can name a school, the acting person, a role or a requester kind for the caller: those come from the session and the school's own records.
 * No field carries a password, a key, a diagnosis or a safeguarding narrative; the database also refuses text that looks like one.
 */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(3, 500);
const idem = z.string().trim().min(8).max(100);
const ver = z.number().int().min(1);
const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/, "letters, digits, dot, dash or underscore");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const intq = z.coerce.number().int().min(0).max(100000);
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const DUTY_ROLES = ["helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "agent", "specialist", "auditor", "document_reviewer"] as const;
export const FAMILIES = ["it", "facilities", "transport", "administration", "library", "finance", "hr", "academic", "cafeteria_hostel", "general"] as const;
export const REQUESTERS = ["staff", "guardian", "student"] as const;
export const RESOLUTION_CODES = ["fixed", "provided", "workaround", "not_reproducible", "no_response", "out_of_scope", "other"] as const;

export const dutyAssign = z.object({ user_id: uuid, role: z.enum(DUTY_ROLES), campus_id: uuid.nullish() }).strict();

// catalogue
export const categoryCreate = z.object({ code, name: text(2, 100), family: z.enum(FAMILIES), parent_id: uuid.optional() }).strict();
export const categoryUpdate = z.object({ name: text(2, 100).optional(), status: z.enum(["active", "retired"]).optional() }).strict();
export const calendarCreate = z.object({ name: text(2, 100), campus_id: uuid.optional(), work_days: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(), start_min: z.number().int().min(0).max(1439).optional(), end_min: z.number().int().min(1).max(1440).optional(),
  is_default: z.boolean().optional(), holidays: z.array(z.object({ day: date, label: text(2, 100) }).strict()).max(120).optional() }).strict();
export const calendarUpdate = z.object({ name: text(2, 100).optional(), work_days: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(), start_min: z.number().int().min(0).max(1439).optional(), end_min: z.number().int().min(1).max(1440).optional(),
  status: z.enum(["active", "retired"]).optional(), holidays: z.array(z.object({ day: date, label: text(2, 100) }).strict()).max(120).optional() }).strict();
const target = z.object({ priority: z.enum(PRIORITIES), first_response_min: z.number().int().min(1).max(100000), resolution_min: z.number().int().min(1).max(500000), at_risk_pct: z.number().int().min(10).max(99).optional() }).strict();
export const slaPolicyCreate = z.object({ name: text(2, 100), calendar_id: uuid.optional(), pause_third_party: z.boolean().optional(), targets: z.array(target).min(1).max(4) }).strict();
export const slaPolicyUpdate = z.object({ name: text(2, 100).optional(), calendar_id: uuid.nullish(), pause_third_party: z.boolean().optional(), status: z.enum(["active", "retired"]).optional(), targets: z.array(target).min(1).max(4).optional() }).strict();
export const teamCreate = z.object({ name: text(2, 100), department: text(2, 80).optional(), campus_id: uuid.optional() }).strict();
export const teamUpdate = z.object({ name: text(2, 100).optional(), department: text(2, 80).nullish(), status: z.enum(["active", "retired"]).optional() }).strict();
export const teamMember = z.object({ user_id: uuid, role: z.enum(["lead", "member"]).optional(), remove: z.boolean().optional() }).strict();
export const availability = z.object({ available: z.boolean() }).strict();
export const queueCreate = z.object({ name: text(2, 100), team_id: uuid, campus_id: uuid.optional(), assign_mode: z.enum(["manual", "least_loaded"]).optional(), max_open_per_agent: z.number().int().min(1).max(500).optional() }).strict();
export const queueUpdate = z.object({ name: text(2, 100).optional(), assign_mode: z.enum(["manual", "least_loaded"]).optional(), max_open_per_agent: z.number().int().min(1).max(500).nullish(), status: z.enum(["active", "retired"]).optional() }).strict();
/** A request form is data: typed fields only, no code, no expressions. The database validates it again. */
export const formField = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), label: text(1, 100), type: z.enum(["text", "longtext", "number", "date", "select", "boolean"]), required: z.boolean().optional(),
  options: z.array(text(1, 60)).min(2).max(20).optional(), max_length: z.number().int().min(1).max(2000).optional(), min: z.number().optional(), max: z.number().optional(), help: text(1, 200).optional() }).strict();
export const serviceCreate = z.object({ code, name: text(3, 120), description: text(1, 800).optional(), category_id: uuid, department: text(2, 80).optional(), queue_id: uuid, form_schema: z.array(formField).max(30).optional(), required_info: text(1, 500).optional(),
  default_priority: z.enum(PRIORITIES).optional(), sla_policy_id: uuid.optional(), approval_required: z.boolean().optional(), eligible: z.array(z.enum(REQUESTERS)).min(1).max(3).optional(), visible: z.boolean().optional(), campus_ids: z.array(uuid).max(50).optional() }).strict();
export const serviceUpdate = z.object({ name: text(3, 120).optional(), description: text(1, 800).nullish(), department: text(2, 80).nullish(), queue_id: uuid.optional(), form_schema: z.array(formField).max(30).optional(), required_info: text(1, 500).nullish(),
  default_priority: z.enum(PRIORITIES).optional(), sla_policy_id: uuid.nullish(), approval_required: z.boolean().optional(), eligible: z.array(z.enum(REQUESTERS)).min(1).max(3).optional(), visible: z.boolean().optional(), campus_ids: z.array(uuid).max(50).optional(), expected_version: ver.optional() }).strict();
export const servicesQuery = z.object({ campus_id: uuid.optional(), category_id: uuid.optional(), q: text(1, 80).optional() }).strict();

// tickets
export const ticketCreate = z.object({ idempotency_key: idem, campus_id: uuid, service_id: uuid.optional(), category_id: uuid.optional(), subject: text(3, 160), description: text(1, 4000).optional(), form_data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  request_type: z.enum(["incident", "request", "question", "change"]).optional(), urgency: z.enum(["low", "medium", "high"]).optional(), priority: z.enum(PRIORITIES).optional(), requester_user_id: uuid.optional(), source: z.enum(["portal", "staff_entered", "phone", "walk_in"]).optional(),
  affected_student_id: uuid.optional(), queue_id: uuid.optional(), department: text(2, 80).optional() }).strict();
export const ticketsQuery = z.object({ status: z.enum(["new", "submitted", "acknowledged", "triaged", "assigned", "in_progress", "awaiting_requester", "awaiting_third_party", "resolved", "closed", "reopened", "cancelled"]).optional(), queue_id: uuid.optional(), campus_id: uuid.optional(),
  category_id: uuid.optional(), assigned_to: uuid.optional(), priority: z.enum(PRIORITIES).optional(), unassigned: flag.optional(), mine: flag.optional(), archived: flag.optional(), q: text(1, 80).optional(), limit: intq.optional(), offset: intq.optional() }).strict();
export const expectedVersion = z.object({ expected_version: ver }).strict();
export const triage = z.object({ expected_version: ver, category_id: uuid.optional(), priority: z.enum(PRIORITIES).optional(), urgency: z.enum(["low", "medium", "high"]).optional(), request_type: z.enum(["incident", "request", "question", "change"]).optional(), queue_id: uuid.optional(), department: text(2, 80).nullish() }).strict();
export const assign = z.object({ expected_version: ver, user_id: uuid.optional(), reason: text(3, 500).optional() }).strict();
export const statusChange = z.object({ expected_version: ver, to: z.enum(["in_progress", "awaiting_requester", "awaiting_third_party"]), note: text(1, 1000).optional() }).strict();
export const resolve = z.object({ expected_version: ver, resolution_code: z.enum(RESOLUTION_CODES), resolution_summary: text(3, 2000) }).strict();
export const reasonVersion = z.object({ expected_version: ver, reason }).strict();
export const duplicate = z.object({ expected_version: ver, duplicate_of: uuid }).strict();
export const rating = z.object({ rating: z.number().int().min(1).max(5), comment: text(1, 500).optional() }).strict();
export const message = z.object({ kind: z.enum(["reply", "requester_reply", "internal_note", "handover", "clarification"]), body: text(1, 4000), mentions: z.array(uuid).max(10).optional() }).strict();
export const attachmentAdd = z.object({ document_id: uuid, visibility: z.enum(["requester", "internal"]).optional(), classification: z.enum(["attachment", "evidence", "resolution", "restricted"]).optional(), note: text(1, 300).optional() }).strict();
export const approvalRequest = z.object({ expected_version: ver, reason }).strict();
export const approvalDecision = z.object({ decision: z.enum(["approved", "rejected"]), reason }).strict();
export const refAdd = z.object({ module: z.enum(["M15", "M17", "M23", "M36", "M37"]), ref_type: z.enum(["fac_request", "fac_location", "itm_asset", "itm_ticket", "vendor", "fixed_asset", "transport_route", "cmp_obligation", "cmp_finding"]), ref_id: uuid, relation: z.enum(["related", "routed_to", "originated_from", "caused_by"]).optional() }).strict();
export const refsForQuery = z.object({ ref_type: z.enum(["fac_request", "fac_location", "itm_asset", "itm_ticket", "vendor", "fixed_asset", "transport_route", "cmp_obligation", "cmp_finding"]), ref_id: uuid }).strict();
export const slaOverviewQuery = z.object({ state: z.enum(["at_risk", "breached", "paused"]).optional(), campus_id: uuid.optional(), queue_id: uuid.optional() }).strict();
export const escalationsQuery = z.object({ ticket_id: uuid.optional() }).strict();

// knowledge base
export const articleCreate = z.object({ title: text(3, 160), body: text(1, 8000), kind: z.enum(["faq", "guide", "troubleshooting"]).optional(), audience: z.enum(["requester", "staff"]).optional(), category_id: uuid.optional(), service_id: uuid.optional(), tags: z.array(text(1, 30)).max(8).optional() }).strict();
export const articleUpdate = z.object({ expected_version: ver, title: text(3, 160).optional(), body: text(1, 8000).optional(), kind: z.enum(["faq", "guide", "troubleshooting"]).optional(), category_id: uuid.nullish(), service_id: uuid.nullish(), tags: z.array(text(1, 30)).max(8).optional() }).strict();
export const articleReview = z.object({ decision: z.enum(["publish", "return"]), note: text(3, 500).optional() }).strict();
export const articlesQuery = z.object({ q: text(1, 80).optional(), kind: z.enum(["faq", "guide", "troubleshooting"]).optional(), category_id: uuid.optional(), service_id: uuid.optional(), status: z.enum(["draft", "in_review", "published", "archived"]).optional() }).strict();
export const suggestQuery = z.object({ service_id: uuid.optional(), category_id: uuid.optional(), text: text(1, 200).optional() }).strict();
export const articleFeedback = z.object({ useful: z.boolean(), comment: text(1, 300).optional() }).strict();
export const articleDoc = z.object({ document_id: uuid }).strict();

// reports
export const REPORT_KINDS = ["volume", "open", "unassigned", "sla_response", "sla_resolution", "breached", "escalations", "resolution_time", "reopened", "queue_workload", "agent_workload", "satisfaction", "service_performance", "trends"] as const;
export const reportQuery = z.object({ kind: z.enum(REPORT_KINDS), from: date.optional(), to: date.optional(), campus_id: uuid.optional(), export: flag.optional() }).strict();
export const auditQuery = z.object({ action: text(1, 60).optional(), ref_id: uuid.optional(), from: date.optional(), to: date.optional(), limit: intq.optional() }).strict();
export const reasonBody = z.object({ reason }).strict();
