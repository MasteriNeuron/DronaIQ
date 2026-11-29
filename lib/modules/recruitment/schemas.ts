import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const JOB_OPENING_STATUSES = ["draft", "open", "closed"] as const;
export type JobOpeningStatus = (typeof JOB_OPENING_STATUSES)[number];

export const STAFF_CATEGORIES = ["teaching", "non_teaching", "admin"] as const;
export type StaffCategory = (typeof STAFF_CATEGORIES)[number];

export const APPLICATION_STAGES = [
  "applied",
  "screening",
  "interview",
  "offer_pending",
  "offered",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

const storageKeyField = z
  .string()
  .trim()
  .refine((v) => isValidStorageKey(v), {
    message: "resume_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
  })
  .nullable()
  .optional();

export const interviewNoteSchema = z.object({
  interviewer: z.string().trim().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rating: z.number().int().min(1).max(5).optional(),
  notes: z.string().trim().min(1).max(1000),
});

export const createJobOpeningSchema = z.object({
  title: z.string().trim().min(1).max(160),
  department: z.string().trim().max(100).nullable().optional(),
  designation: z.string().trim().max(100).nullable().optional(),
  staff_category: z.enum(STAFF_CATEGORIES).default("teaching"),
  vacancies: z.number().int().min(1).max(100).default(1),
  status: z.enum(JOB_OPENING_STATUSES).default("draft"),
  description: z.string().trim().max(5000).nullable().optional(),
});

export const patchJobOpeningSchema = createJobOpeningSchema.partial();

export const createApplicationSchema = z.object({
  job_opening_id: z.string().uuid(),
  candidate_name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().transform((e) => e.toLowerCase()).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  qualification: z.string().trim().max(200).nullable().optional(),
  experience_years: z.number().min(0).max(60).nullable().optional(),
  resume_storage_key: storageKeyField,
  interview_notes_json: z.array(interviewNoteSchema).max(20).default([]),
});

export const patchApplicationSchema = z.object({
  qualification: z.string().trim().max(200).nullable().optional(),
  experience_years: z.number().min(0).max(60).nullable().optional(),
  resume_storage_key: storageKeyField,
  stage: z
    .enum(["applied", "screening", "interview", "offer_pending", "rejected", "withdrawn"])
    .optional(),
  interview_notes_json: z.array(interviewNoteSchema).max(20).optional(),
  offered_ctc_paise: z.number().int().min(0).nullable().optional(),
});

export const approveOfferSchema = z.object({
  offered_ctc_paise: z.number().int().min(0).optional(),
});

export const convertToStaffSchema = z.object({
  employee_code: z.string().trim().min(2).max(40).optional(),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
