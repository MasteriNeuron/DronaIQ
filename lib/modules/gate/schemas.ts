import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const VISITOR_TYPES = [
  "parent",
  "vendor",
  "guest",
  "interview_candidate",
  "government_official",
  "maintenance",
] as const;
export type VisitorType = (typeof VISITOR_TYPES)[number];

export const ID_PROOF_TYPES = [
  "driving_license",
  "pan",
  "voter_id",
  "passport",
  "school_id",
  "other",
] as const;
export type IdProofType = (typeof ID_PROOF_TYPES)[number];

export const VISITOR_STATUSES = [
  "pending_host_approval",
  "checked_in",
  "checked_out",
  "denied",
] as const;
export type VisitorStatus = (typeof VISITOR_STATUSES)[number];

export const VERIFICATION_METHODS = [
  "parent_phone_confirmed",
  "otp_verified",
  "guardian_in_person",
  "written_note_verified",
] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const STUDENT_PASS_STATUSES = [
  "pending_approval",
  "approved",
  "exited",
  "cancelled",
  "denied",
] as const;
export type StudentPassStatus = (typeof STUDENT_PASS_STATUSES)[number];

const storageKeyField = z
  .string()
  .trim()
  .refine((v) => isValidStorageKey(v), {
    message: "storage_key must be a safe internal B2 object key (no URLs or path traversal)",
  })
  .nullable()
  .optional();

export const createVisitorSchema = z.object({
  visitor_name: z.string().trim().min(1).max(160),
  phone: z.string().trim().min(7).max(20),
  visitor_type: z.enum(VISITOR_TYPES),
  id_proof_type: z.enum(ID_PROOF_TYPES),
  id_proof_last4: z
    .string()
    .trim()
    .max(4, "id_proof_last4 must be at most 4 characters (DPDP minimization)")
    .regex(/^[A-Za-z0-9]{1,4}$/, "id_proof_last4 must be 1 to 4 alphanumeric characters")
    .nullable()
    .optional(),
  purpose: z.string().trim().min(2).max(500),
  host_staff_id: z.string().uuid().nullable().optional(),
  vehicle_no: z.string().trim().max(30).nullable().optional(),
  badge_no: z.string().trim().max(30).nullable().optional(),
  photo_storage_key: storageKeyField,
});

export const approveVisitorSchema = z.object({
  badge_no: z.string().trim().max(30).nullable().optional(),
});

export const denyVisitorSchema = z.object({
  denial_reason: z.string().trim().min(3).max(500),
});

export const createStudentPassSchema = z.object({
  student_id: z.string().uuid(),
  guardian_id: z.string().uuid().nullable().optional(),
  pickup_person_name: z.string().trim().min(1).max(160),
  pickup_person_phone: z.string().trim().min(7).max(20),
  relationship: z.string().trim().min(1).max(60),
  reason: z.string().trim().min(2).max(500),
  verification_method: z.enum(VERIFICATION_METHODS),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, "OTP must be 4 to 8 digits")
    .optional(),
});

export const approveStudentPassSchema = z.object({
  verification_method: z.enum(VERIFICATION_METHODS).optional(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, "OTP must be 4 to 8 digits")
    .optional(),
});

export const exitStudentPassSchema = z.object({
  verification_method: z.enum(VERIFICATION_METHODS).optional(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, "OTP must be 4 to 8 digits")
    .optional(),
});
