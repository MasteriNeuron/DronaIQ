import { z } from "zod";
import { email, isoDate, phone, uuid } from "../common";

/** `.strict()` rejects an Aadhaar number (or any unknown key) instead of silently storing or dropping it. */
export const applicantInput = z.object({
  full_name: z.string().trim().min(1).max(120),
  dob: isoDate,
  gender: z.enum(["male", "female", "other"]),
  blood_group: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).optional(),
  category: z.enum(["general", "obc", "sc", "st", "ews", "other"]).optional(),
  rte_beneficiary: z.boolean().optional(),
  pen_number: z.string().regex(/^\d{11}$/, "PEN is 11 digits").optional(),
  previous_school: z.string().trim().max(200).optional(),
}).strict();

export const guardianApplicantInput = z.object({
  full_name: z.string().trim().min(1).max(120),
  phone,
  email: email.optional(),
  relationship: z.enum(["father", "mother", "legal_guardian", "other"]),
  occupation: z.string().trim().max(80).optional(),
  address_json: z.record(z.string(), z.string().max(200)).optional(),
}).strict();

export const documentEntry = z.object({
  doc_type: z.string().trim().min(1).max(60),
  verified: z.boolean().default(false),
  storage_key: z.string().max(300).refine((k) => !k.includes("..") && !k.startsWith("/") && !/^[a-z]+:/i.test(k), "must be a relative storage key").optional(),
}).strict();

const feeStatus = z.enum(["unpaid", "paid", "waived"]);

export const applicationCreate = z.object({
  enquiry_id: uuid.optional(),
  academic_session_id: uuid,
  target_class_id: uuid,
  application_no: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9/_-]{0,39}$/).optional(),
  applicant: applicantInput,
  guardian: guardianApplicantInput,
  documents: z.array(documentEntry).max(30).default([]),
  application_fee_status: feeStatus.default("waived"),
  application_fee_amount_paise: z.number().int().min(0).max(100_000_00).default(0),
  status: z.enum(["draft", "submitted"]).default("submitted"),
}).strict();

export const applicationPatch = z.object({
  status: z.enum(["draft", "submitted", "under_review", "shortlisted", "seat_offered", "rejected", "withdrawn"]),
  applicant: applicantInput,
  guardian: guardianApplicantInput,
  documents: z.array(documentEntry).max(30),
  application_fee_status: feeStatus,
  application_fee_amount_paise: z.number().int().min(0).max(100_000_00),
  allotted_section_id: uuid.nullable(),
}).partial().strict();

export const enrollInput = z.object({
  section_id: uuid,
  admission_no: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9/_-]*$/, "letters, digits, / - _ only"),
  roll_no: z.number().int().min(1).max(9999).nullable().default(null),
}).strict();

export const applicationFilters = z.object({
  academic_session_id: uuid.optional(),
  target_class_id: uuid.optional(),
  status: z.enum(["draft", "submitted", "under_review", "shortlisted", "seat_offered", "enrolled", "rejected", "withdrawn"]).optional(),
  q: z.string().trim().max(80).optional(),
});
