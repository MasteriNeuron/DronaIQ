import { z } from "zod";

const id = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const phone = z.string().trim().regex(/^\+?[0-9]{10,15}$/, "enter a phone number with 10 to 15 digits");

export const leadCreate = z.object({
  parent_name: text(120), phone, email: z.string().trim().email().max(160).optional(), child_name: text(120).optional(), class_applying: text(60).optional(),
  source_key: z.string().trim().regex(/^[a-z][a-z0-9_-]{1,40}$/).optional(), campaign: text(120).optional(), notes: text(1000).optional(),
}).strict();
export const leadFilters = z.object({ stage: text(40), source: text(40), assigned_to: id, q: text(80), overdue: z.enum(["true"]) }).partial();
export const assignInput = z.object({ to: id }).strict();
export const lostInput = z.object({ reason: text(300) }).strict();
export const followupInput = z.object({ kind: z.enum(["call", "visit", "message", "task"]), title: text(160), due_at: z.string().datetime(), assigned_to: id.optional() }).strict();
export const followupComplete = z.object({ outcome: text(300).optional(), cancel: z.boolean().optional() }).strict();
export const callInput = z.object({ direction: z.enum(["inbound", "outbound"]), outcome: text(40), duration_s: z.number().int().min(0).max(14400).optional(), notes: text(1000).optional() }).strict();
export const duplicateDecision = z.object({ decision: z.enum(["merged", "dismissed"]) }).strict();
export const sourceInput = z.object({ key: z.string().trim().regex(/^[a-z][a-z0-9_-]{1,40}$/), name: text(80), kind: z.enum(["website", "walk_in", "phone", "referral", "campaign", "event", "partner", "other"]), active: z.boolean().default(true) }).strict();
export const counsellorInput = z.object({ user: id, active: z.boolean(), max_open: z.number().int().min(1).max(500).default(60) }).strict();

export const formField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), type: z.enum(["text", "number", "date", "select", "boolean", "long_text"]), label: text(120), required: z.boolean().optional(),
  options: z.array(text(80)).min(1).max(40).optional(),
}).strict();
export const formInput = z.object({ fields: z.array(formField).min(1).max(60) }).strict();

export const applicationStart = z.object({ lead: id, session: id, class: id }).strict();
const guardian = z.object({
  relationship: z.enum(["father", "mother", "guardian", "grandparent", "sibling", "other"]), full_name: text(120), phone, email: z.string().email().max(160).optional(),
  occupation: text(80).optional(), is_primary: z.boolean().optional(),
}).strict();
export const applicationData = z.object({
  applicant: z.object({ full_name: text(120), dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), gender: text(20).optional() }).strict().optional(),
  guardians: z.array(guardian).min(1).max(4).refine((g) => g.filter((x) => x.is_primary).length === 1, "mark exactly one guardian as primary").optional(),
  answers: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])).optional(),
}).strict();
export const transitionInput = z.object({ to: z.enum(["under_review", "shortlisted", "waitlisted", "rejected", "withdrawn"]), reason: text(300).optional() }).strict();
export const linkInput = z.object({ ttl_hours: z.number().int().min(1).max(720).default(72) }).strict();
export const approvalAction = z.enum(["approve_admission", "waive_application_fee", "override_capacity", "reinstate_application"]);
export const approvalRequest = z.object({ action: approvalAction, reason: text(300), payload: z.record(z.string(), z.unknown()).optional() }).strict();
export const approvalDecision = z.object({ approve: z.boolean(), note: text(300).optional() }).strict();

export const requirementInput = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), label: text(120), mandatory: z.boolean(), class: id.optional(), active: z.boolean().default(true) }).strict();
export const attachInput = z.object({ document_ref: id }).strict();
export const verifyInput = z.object({ accept: z.boolean(), reason: text(300).optional() }).strict();
export const waiveInput = z.object({ reason: text(300) }).strict();
export const assessmentInput = z.object({ session: id, class: id, kind: z.enum(["entrance_test", "interview", "observation", "other"]), name: text(80), max: z.number().positive().max(1000), pass: z.number().min(0).max(1000).optional() }).strict();
export const bookingInput = z.object({ application: id, when: z.string().datetime(), venue: text(120).optional(), panel: id.optional() }).strict();
export const scoreInput = z.object({ status: z.enum(["completed", "absent", "cancelled"]), marks: z.number().min(0).max(1000).optional(), remarks: text(300).optional(), reason: text(300).optional() }).strict();

export const meritCriteria = z.object({
  components: z.array(z.object({ assessment_id: id, weight: z.number().positive().max(100) }).strict()).min(1).max(10), min_total: z.number().min(0).max(100).optional(),
  age_cutoff: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), require_fee: z.boolean().optional(), tie_breakers: z.array(z.enum(["dob_older", "submitted_earlier", "application_no"])).max(3).optional(),
}).strict().refine((c) => Math.abs(c.components.reduce((s, x) => s + x.weight, 0) - 100) < 0.001, "weights must add up to 100");
export const policyInput = z.object({ session: id, class: id, criteria: meritCriteria }).strict();
export const seatsInput = z.object({ session: id, class: id, category: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/).default("general"), seats: z.number().int().min(0).max(5000) }).strict();
export const settingsInput = z.object({
  application_fee_paise: z.number().int().min(0).max(10_000_000).optional(), offer_valid_hours: z.number().int().min(1).max(720).optional(), applicant_link_hours: z.number().int().min(1).max(720).optional(),
}).strict();
export const allocateInput = z.object({ category: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/).default("general") }).strict();
export const offerInput = z.object({ category: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/).default("general"), override_approval: id.optional() }).strict();
export const offerResponse = z.object({ accept: z.boolean(), note: text(300).optional() }).strict();
export const approvalRef = z.object({ approval: id }).strict();
export const eraseInput = z.object({ lead: id.optional(), application: id.optional(), reason: text(300) }).strict().refine((v) => v.lead || v.application, "name a lead or an application");

/** What the family sends through its secure link. */
export const applicantSave = z.object({ data: applicationData, submit: z.boolean().default(false) }).strict();
export const applicantRespond = z.object({ accept: z.boolean(), note: text(300).optional() }).strict();
export const applicantToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
