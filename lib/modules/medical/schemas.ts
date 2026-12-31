import { z } from "zod";

/** Shapes only. The database decides who may do what, whether a child is in scope, and whether the values make sense; it answers 22023 with a plain reason when they do not. */
export const idParam = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
const version = z.number().int().min(0).optional();

export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).optional(), offset: z.coerce.number().int().min(0).optional() });
export const listQuery = pageQuery.extend({ student_id: uuid.optional(), campus_id: uuid.optional(), status: z.string().max(30).optional(), severity: z.string().max(30).optional(), from: z.string().max(40).optional(), to: z.string().max(40).optional() });

export const designationSchema = z.object({ user_id: uuid, role: z.enum(["medical", "counsellor", "safeguarding"]), campus_id: uuid.nullable().optional(), action: z.enum(["grant", "revoke"]).default("grant") }).strict();

export const profileSchema = z.object({
  blood_group: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"]).optional(), height_cm: z.number().min(30).max(250).nullable().optional(), weight_kg: z.number().min(2).max(300).nullable().optional(),
  physician_name: text(120).nullable().optional(), physician_phone: z.string().max(20).nullable().optional(), history_summary: z.string().max(2000).nullable().optional(), emergency_treatment_note: z.string().max(500).nullable().optional(),
  expected_version: version,
}).strict();
export const conditionSchema = z.object({
  id: uuid.optional(), kind: z.enum(["allergy", "chronic", "disability", "dietary", "other"]).optional(), name: text(120).optional(), severity: z.enum(["mild", "moderate", "severe", "life_threatening"]).optional(),
  reaction: z.string().max(300).nullable().optional(), action_plan: z.string().max(800).nullable().optional(), is_alert: z.boolean().optional(), status: z.enum(["active", "resolved"]).optional(), onset_on: day.nullable().optional(), expected_version: version,
}).strict();
export const contactSchema = z.object({
  id: uuid.optional(), guardian_id: uuid.optional(), full_name: text(120).optional(), phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/).optional(), relationship: text(60).optional(), priority: z.number().int().min(1).max(9).optional(),
  can_authorize_treatment: z.boolean().optional(), active: z.boolean().optional(),
}).strict();
export const consentSchema = z.object({ guardian_id: uuid, kind: z.enum(["medication_administration", "emergency_treatment", "data_sharing", "screening", "counselling"]), scope: z.string().max(200).optional(), valid_from: day.optional(), valid_to: day.optional(), evidence_ref: z.string().max(60).optional() }).strict();
export const revokeSchema = z.object({ reason: text(300) }).strict();
export const parentConsentSchema = z.object({ kind: z.enum(["medication_administration", "emergency_treatment", "data_sharing", "screening", "counselling"]), action: z.enum(["grant", "revoke"]).default("grant"), scope: z.string().max(200).optional(), valid_to: day.optional() }).strict();

export const medicationSchema = z.object({
  id: uuid.optional(), name: text(120).optional(), dose: text(80).optional(), route: z.enum(["oral", "inhaled", "topical", "injection", "drops", "other"]).optional(), frequency: text(120).optional(), min_interval_hours: z.number().min(0.5).max(72).nullable().optional(),
  max_doses_per_day: z.number().int().min(1).max(24).nullable().optional(), prescriber: text(120).optional(), instructions: z.string().max(500).nullable().optional(), starts_on: day.optional(), ends_on: day.nullable().optional(),
  requires_consent: z.boolean().optional(), supply_id: uuid.optional(), status: z.enum(["active", "stopped"]).optional(), stopped_reason: z.string().max(200).optional(), expected_version: version,
}).strict();
export const administerSchema = z.object({
  idempotency_key: z.string().min(8).max(100), outcome: z.enum(["given", "refused", "missed", "held"]).default("given"), dose_given: z.string().max(80).optional(), witness_user_id: uuid.optional(), emergency_override: z.boolean().optional(),
  note: z.string().max(300).optional(), stock_qty: z.number().positive().max(1000).optional(),
}).strict();

export const visitOpenSchema = z.object({ student_id: uuid, complaint: text(500), vitals: z.record(z.string(), z.union([z.string().max(40), z.number()])).optional(), incident_id: uuid.optional() }).strict();
export const visitUpdateSchema = z.object({ vitals: z.record(z.string(), z.union([z.string().max(40), z.number()])).optional(), assessment: z.string().max(1000).optional(), treatment: z.string().max(1000).optional(),
  outcome: z.enum(["returned_to_class", "rested_in_clinic", "sent_home", "referred_to_hospital", "follow_up_needed"]).optional(), follow_up_on: day.nullable().optional(), expected_version: version }).strict();
export const visitCloseSchema = z.object({ outcome: z.enum(["returned_to_class", "rested_in_clinic", "sent_home", "referred_to_hospital", "follow_up_needed"]).optional(), treatment: z.string().max(1000).optional(), notify_guardians: z.boolean().optional() }).strict();

export const incidentSchema = z.object({
  student_id: uuid, kind: z.enum(["injury", "illness", "accident", "allergic_reaction", "other"]), severity: z.enum(["minor", "moderate", "serious", "critical"]).default("minor"), occurred_at: z.string().max(40).optional(), location: z.string().max(120).optional(),
  description: text(1500), first_aid: z.string().max(800).optional(), witnesses: z.string().max(300).optional(), hospital_referral: z.boolean().optional(), notify_guardians: z.boolean().optional(), idempotency_key: z.string().min(8).max(100).optional(),
}).strict();
export const incidentEventSchema = z.object({ kind: z.enum(["first_aid", "guardian_called", "ambulance_called", "hospital_transfer", "cpr_aed", "observation", "reviewed", "closed"]), note: z.string().max(500).optional(), expected_version: version }).strict();

export const docLinkSchema = z.object({ doc_kind: z.enum(["medical_certificate", "prescription", "vaccination_card", "consent_form", "report", "other"]), label: z.string().max(120).optional(), document_ref: z.string().regex(/^m25:doc:[0-9a-f-]{36}$/), valid_from: day.optional(), valid_to: day.optional(), visit_id: uuid.optional(), incident_id: uuid.optional() }).strict();
export const immunizationSchema = z.object({
  student_id: uuid, vaccine: text(80), dose_no: z.number().int().min(1).max(10).default(1), status: z.enum(["given", "due", "overdue", "exempt"]).default("given"), given_on: day.optional(), due_on: day.optional(), batch_no: z.string().max(60).optional(),
  facility: z.string().max(120).optional(), exemption_reason: z.string().max(300).optional(), document_ref: z.string().regex(/^m25:doc:[0-9a-f-]{36}$/).optional(),
}).strict();
export const screeningSchema = z.object({ kind: z.enum(["vision", "hearing", "dental", "height_weight", "general"]), screened_on: day, result: z.record(z.string(), z.union([z.string().max(60), z.number(), z.boolean()])).optional(), outcome: z.enum(["normal", "follow_up", "referred"]), follow_up_on: day.optional(), note: z.string().max(500).optional(), notify_guardians: z.boolean().optional() }).strict();

export const emergencySchema = z.object({ idempotency_key: z.string().min(8).max(100), reason: text(300).refine((v) => v.length >= 10, "Give a reason of at least 10 characters") }).strict();
export const disclosureSchema = z.object({ recipient: text(200), categories: z.array(z.enum(["allergy", "conditions", "medication", "immunization", "incidents", "contacts", "documents"])).min(1).max(8), purpose: text(300) }).strict();

export const supplySchema = z.object({ id: uuid.optional(), name: text(120).optional(), category: z.enum(["medicine", "first_aid", "equipment", "consumable"]).optional(), unit: z.string().max(20).optional(), campus_id: uuid.optional(), reorder_level: z.number().min(0).optional(), controlled: z.boolean().optional(), active: z.boolean().optional() }).strict();
export const receiveSchema = z.object({ batch_no: text(60), expiry_on: day, qty: z.number().positive().max(100000) }).strict();
export const dispenseSchema = z.object({ qty: z.number().positive().max(100000) }).strict();
export const stockQuery = z.object({ expiring_within_days: z.coerce.number().int().min(1).max(365).optional() });
export const reportQuery = z.object({ report: z.enum(["visits", "incidents", "immunization", "welfare", "inventory"]), from: day.optional(), to: day.optional() });
export const logQuery = pageQuery.extend({ student_id: uuid.optional(), actor_id: uuid.optional(), category: z.enum(["medical", "welfare", "safeguarding", "emergency", "family", "inventory", "admin"]).optional(), emergency: z.enum(["true", "false"]).optional() });

export const referralSchema = z.object({ student_id: uuid, route: z.enum(["counselling", "safeguarding"]), reason: text(1000).refine((v) => v.length >= 10, "Give at least 10 characters"), urgency: z.enum(["routine", "soon", "urgent"]).optional() }).strict();
export const declineSchema = z.object({ note: text(300) }).strict();
export const caseOpenSchema = z.object({ student_id: uuid, kind: z.enum(["wellbeing", "counselling", "safeguarding"]).default("counselling"), referral_id: uuid.optional(), concern: text(300).optional(), severity: z.enum(["low", "moderate", "high", "critical"]).optional(), assigned_to: uuid.optional() }).strict();
export const caseUpdateSchema = z.object({ status: z.enum(["open", "in_progress"]).optional(), severity: z.enum(["low", "moderate", "high", "critical"]).optional(), assigned_to: uuid.optional(), expected_version: version }).strict();
export const caseListQuery = pageQuery.extend({ student_id: uuid.optional(), status: z.string().max(20).optional(), kind: z.enum(["wellbeing", "counselling", "safeguarding"]).optional(), assigned_to: uuid.optional() });
export const noteSchema = z.object({ body: text(4000).refine((v) => v.length >= 3, "Too short") }).strict();
export const followupSchema = z.object({ id: uuid.optional(), due_on: day.optional(), purpose: text(200).optional(), assigned_to: uuid.optional(), status: z.enum(["open", "done", "cancelled"]).optional() }).strict();
export const escalateSchema = z.object({ reason: text(500).refine((v) => v.length >= 10, "Give at least 10 characters") }).strict();
export const closeSchema = z.object({ note: text(1000).refine((v) => v.length >= 10, "Give at least 10 characters"), expected_version: version }).strict();
