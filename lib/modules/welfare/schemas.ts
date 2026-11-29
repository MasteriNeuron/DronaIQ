import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const BLOOD_GROUPS = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
  "unknown",
] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const INFIRMARY_OUTCOMES = [
  "returned_to_class",
  "rested_in_infirmary",
  "sent_home_with_guardian",
  "referred_to_hospital",
] as const;
export type InfirmaryOutcome = (typeof INFIRMARY_OUTCOMES)[number];

export const DISCIPLINE_CATEGORIES = [
  "merit_commendation",
  "attendance_warning",
  "uniform_conduct",
  "bullying",
  "property_damage",
  "academic_integrity",
  "other",
] as const;
export type DisciplineCategory = (typeof DISCIPLINE_CATEGORIES)[number];

export const DISCIPLINE_SEVERITIES = [
  "positive",
  "minor",
  "moderate",
  "serious",
] as const;
export type DisciplineSeverity = (typeof DISCIPLINE_SEVERITIES)[number];

export const DISCIPLINE_STATUSES = [
  "logged",
  "under_principal_review",
  "resolved",
  "dismissed",
] as const;
export type DisciplineStatus = (typeof DISCIPLINE_STATUSES)[number];

export const SCHOLARSHIP_TYPES = [
  "merit",
  "need_based",
  "sports",
  "sibling",
  "government",
  "staff_ward",
] as const;
export type ScholarshipType = (typeof SCHOLARSHIP_TYPES)[number];

export const SCHOLARSHIP_STATUSES = [
  "applied",
  "approved",
  "rejected",
  "revoked",
] as const;
export type ScholarshipStatus = (typeof SCHOLARSHIP_STATUSES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const upsertHealthProfileSchema = z.object({
  blood_group: z.enum(BLOOD_GROUPS).default("unknown"),
  allergies_text: z.string().trim().max(1000).nullable().optional(),
  chronic_conditions_text: z.string().trim().max(1000).nullable().optional(),
  emergency_contact_name: z.string().trim().max(160).nullable().optional(),
  emergency_contact_phone: z.string().trim().max(20).nullable().optional(),
  doctor_name: z.string().trim().max(160).nullable().optional(),
  doctor_phone: z.string().trim().max(20).nullable().optional(),
  last_checkup_on: dateYmd.nullable().optional(),
  height_cm: z.number().positive().max(260).nullable().optional(),
  weight_kg: z.number().positive().max(300).nullable().optional(),
});

export const createInfirmaryVisitSchema = z.object({
  academic_session_id: z.string().uuid(),
  student_id: z.string().uuid(),
  visited_at: z.string().datetime().optional(),
  chief_complaint: z.string().trim().min(2).max(500),
  temperature_c: z.number().min(30).max(45).nullable().optional(),
  treatment_given: z.string().trim().max(1000).nullable().optional(),
  medication_administered: z.string().trim().max(500).nullable().optional(),
  outcome: z.enum(INFIRMARY_OUTCOMES),
  parent_notified: z.boolean().default(false),
});

export const createDisciplineSchema = z.object({
  academic_session_id: z.string().uuid(),
  student_id: z.string().uuid(),
  incident_date: dateYmd,
  category: z.enum(DISCIPLINE_CATEGORIES),
  severity: z.enum(DISCIPLINE_SEVERITIES),
  description: z.string().trim().min(3).max(2000),
  action_taken: z.string().trim().max(1000).nullable().optional(),
  is_shared_with_parent: z.boolean().default(false),
});

export const reviewDisciplineSchema = z.object({
  status: z.enum(["under_principal_review", "resolved", "dismissed"]),
  action_taken: z.string().trim().max(1000).nullable().optional(),
  is_shared_with_parent: z.boolean().optional(),
});

export const createScholarshipSchema = z.object({
  academic_session_id: z.string().uuid(),
  student_id: z.string().uuid(),
  scheme_name: z.string().trim().min(2).max(200),
  scholarship_type: z.enum(SCHOLARSHIP_TYPES),
  amount_paise: z.number().int().positive("Scholarship amount must be strictly positive"),
  supporting_doc_storage_key: z
    .string()
    .trim()
    .refine((v) => isValidStorageKey(v), {
      message: "supporting_doc_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
    })
    .nullable()
    .optional(),
});

export const decideScholarshipSchema = z.object({
  decision: z.enum(["approve", "reject", "revoke"]),
  decision_note: z.string().trim().max(500).nullable().optional(),
});
