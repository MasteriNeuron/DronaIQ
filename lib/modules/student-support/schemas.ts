import { z } from "zod";

/** Request shapes for the Module 34 routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act. */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(3, 300);
const idem = z.string().trim().min(8).max(100);
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, "lower-case letters, digits, - or _");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const stamp = z.string().datetime({ offset: true });
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();

export const DUTY_ROLES = ["support_coordinator", "special_educator", "counsellor", "safeguarding_lead", "safeguarding_officer", "support_auditor", "safeguarding_auditor"] as const;
export const dutyAssign = z.object({ user_id: uuid, role: z.enum(DUTY_ROLES), campus_id: uuid.nullish() }).strict();
export const OPTION_KINDS = ["need_category", "accommodation_category", "concern_category", "risk_level"] as const;
export const optionSave = z.object({ id: uuid.optional(), kind: z.enum(OPTION_KINDS), code: code.optional(), name: text(2, 80), rank: z.number().int().min(0).max(100).optional(), active: z.boolean().optional() }).strict().refine((v) => v.id !== undefined || v.code !== undefined, { message: "a new option needs a code", path: ["code"] });
export const optionsQuery = z.object({ kind: z.enum(OPTION_KINDS) }).strict();

// ---- support profiles and plans (there is deliberately no diagnosis field anywhere) ----
export const profileCreate = z.object({
  student_id: uuid, need_category_ids: z.array(uuid).max(12).optional(), support_summary: text(1, 1500).optional(), communication_preferences: text(1, 600).optional(),
  learning_preferences: text(1, 600).optional(), teaching_strategies: text(1, 1500).optional(), review_due: date.optional(),
}).strict();
export const profileUpdate = z.object({
  need_category_ids: z.array(uuid).max(12).optional(), support_summary: text(1, 1500).nullish(), communication_preferences: text(1, 600).nullish(),
  learning_preferences: text(1, 600).nullish(), teaching_strategies: text(1, 1500).nullish(), review_due: date.nullish(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const profilesQuery = z.object({ status: z.enum(["active", "paused", "closed"]).optional(), campus_id: uuid.optional(), limit, offset }).strict();
export const profileStatus = z.object({ status: z.enum(["active", "paused", "closed"]), reason: reason.optional() }).strict();
export const participantSet = z.object({ user_id: uuid, role: z.enum(["special_educator", "teacher", "support_staff", "counsellor"]), remove: z.boolean().optional() }).strict();

export const PLAN_ITEM_KINDS = ["goal", "objective", "intervention", "instruction"] as const;
const planItem = z.object({ kind: z.enum(PLAN_ITEM_KINDS), body: text(3, 800), measure: text(1, 300).optional(), owner_user_id: uuid.optional(), target_date: date.optional(), guardian_visible: z.boolean().optional(), sort_order: z.number().int().min(0).max(1000).optional() }).strict();
export const planCreate = z.object({ effective_from: date.optional(), effective_to: date.nullish(), review_date: date.optional(), summary: text(1, 1500).optional(), copy_current: z.boolean().optional(), items: z.array(planItem).max(40).optional() }).strict();
export const planItemSave = z.union([planItem.extend({ plan_summary: text(1, 1500).optional() }).strict(), z.object({ remove_id: uuid }).strict()]);
export const decide = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const archive = z.object({ reason }).strict();
export const progressAdd = z.object({ item_id: uuid.optional(), note: text(3, 800), rating: z.enum(["not_started", "emerging", "progressing", "achieved", "not_working"]).optional(), guardian_visible: z.boolean().optional() }).strict();

// ---- accommodations ----
export const ACC_KINDS = ["classroom", "material", "assistive", "communication", "timetable", "exam", "other"] as const;
export const accommodationRequest = z.object({ kind: z.enum(ACC_KINDS), category_id: uuid.optional(), instruction: text(3, 600), effective_from: date.optional(), effective_to: date.nullish() }).strict();
export const withdraw = z.object({ reason }).strict();

// ---- meetings, consent ----
export const meetingSave = z.object({ id: uuid.optional(), plan_id: uuid.optional(), scheduled_at: stamp.optional(), guardians_invited: z.boolean().optional(), calendar_ref: text(1, 200).optional(), status: z.enum(["scheduled", "held", "cancelled"]).optional(), outcome: text(1, 800).optional() }).strict();
export const CONSENT_PURPOSES = ["plan_participation", "share_with_teachers", "assessment_documents", "progress_updates"] as const;
export const guardianConsent = z.object({ purpose: z.enum(CONSENT_PURPOSES), granted: z.boolean(), note: text(1, 300).optional() }).strict();
export const consentRecord = z.object({ guardian_id: uuid, purpose: z.enum(CONSENT_PURPOSES), granted: z.boolean(), note: text(3, 300) }).strict();

// ---- referrals and tasks ----
export const referralCreate = z.object({ student_id: uuid, to_role: z.enum(["special_educator", "counsellor", "support_coordinator"]), reason: text(3, 800), urgency: z.enum(["routine", "urgent"]).optional(), idempotency_key: idem }).strict();
export const referralsQuery = z.object({ status: z.enum(["submitted", "accepted", "rejected", "completed", "withdrawn"]).optional(), limit, offset }).strict();
export const referralDecide = z.object({ accept: z.boolean(), assign_to: uuid.optional(), note: text(3, 300).optional() }).strict();
export const referralComplete = z.object({ handover_note: text(1, 800).optional() }).strict();
export const taskSave = z.union([
  z.object({ id: uuid, status: z.enum(["open", "done", "cancelled"]) }).strict(),
  z.object({ referral_id: uuid, title: text(3, 200), assigned_to: uuid, due_on: date.optional() }).strict(),
  z.object({ plan_id: uuid, title: text(3, 200), assigned_to: uuid, due_on: date.optional() }).strict(),
]);

// ---- documents (M25 keeps the file; the parent is authorised first) ----
export const supportDocLink = z.object({ ref_type: z.enum(["profile", "plan", "referral", "meeting"]), ref_id: uuid, document_id: uuid, kind: z.enum(["plan_document", "assessment", "consent_record", "referral_document", "meeting_record"]) }).strict();
export const supportDocQuery = z.object({ ref_type: z.enum(["profile", "plan", "referral", "meeting"]), ref_id: uuid }).strict();
export const caseDocLink = z.object({ document_id: uuid, kind: z.enum(["evidence", "attachment", "meeting_record", "referral_document"]) }).strict();

// ---- safeguarding ----
export const concernSubmit = z.object({ student_id: uuid.optional(), subject_user_id: uuid.optional(), body: text(3, 4000).optional(), urgency: z.enum(["routine", "urgent", "immediate"]).optional(), idempotency_key: idem }).strict();
export const casesQuery = z.object({ status: z.enum(["new", "triaged", "open", "escalated", "closed"]).optional(), urgency: z.enum(["routine", "urgent", "immediate"]).optional(), campus_id: uuid.optional(), limit: z.coerce.number().int().min(1).max(100).optional(), offset }).strict();
export const TRIAGE_REASONS = ["initial_triage", "risk_assessed", "urgent_concern", "new_information", "review_required"] as const;
export const triage = z.object({ category_id: uuid.optional(), risk_level_id: uuid.optional(), urgency: z.enum(["routine", "urgent", "immediate"]).optional(), review_date: date.optional(), reason_code: z.enum(TRIAGE_REASONS).optional(), note: text(1, 500).optional(), expected_version: z.number().int().min(1).optional() }).strict();
export const assign = z.object({ lead_user_id: uuid, reason_code: z.enum(["lead_assigned", "lead_changed", "conflict_of_interest"]).optional(), note: text(1, 500).optional() }).strict();
export const escalate = z.object({ reason_code: z.enum(["urgent_concern", "threshold_met", "external_referral_needed", "review_required"]).optional(), external: z.boolean().optional(), urgency: z.enum(["urgent", "immediate"]).optional(), m22_referral_id: uuid.optional(), note: text(1, 500).optional() }).strict();
export const closeCase = z.object({ reason_code: z.enum(["actions_complete", "no_further_action"]), note: text(10, 400) }).strict();
export const reopenCase = z.object({ reason_code: z.enum(["new_information", "review_required"]), note: text(10, 400) }).strict();
export const ENTRY_KINDS = ["observation", "disclosure", "follow_up", "action_taken", "referral", "review_outcome", "meeting", "triage_note", "concern_statement"] as const;
export const ENTRY_SOURCES = ["student", "guardian", "staff", "other_permitted", "unknown"] as const;
export const entryAdd = z.object({ kind: z.enum(ENTRY_KINDS), source: z.enum(ENTRY_SOURCES), body: text(3, 4000) }).strict();
export const entryCorrect = z.object({ entry_id: uuid, body: text(3, 4000) }).strict();
export const actionSave = z.union([
  z.object({ id: uuid, status: z.enum(["done", "cancelled"]) }).strict(),
  z.object({ body: text(3, 500), owner_user_id: uuid, due_on: date }).strict(),
]);
export const accessGrant = z.object({ user_id: uuid, role: z.enum(["investigator", "reviewer"]), expires_at: stamp.optional(), note: text(1, 500).optional() }).strict();
export const breakGlass = z.object({ reason: text(20, 400), hours: z.number().int().min(1).max(4), idempotency_key: idem }).strict();
export const breakGlassReview = z.object({ note: text(5, 300) }).strict();
export const auditQuery = z.object({ case_id: uuid.optional(), action: text(3, 60).optional(), student_id: uuid.optional(), limit: z.coerce.number().int().min(1).max(500).optional(), offset }).strict();
export const reportQuery = z.object({ campus_id: uuid.optional() }).strict();
