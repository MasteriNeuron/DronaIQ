import { z } from "zod";
import { email, isoDate, phone, uuid } from "../common";

export const APAAR_STATUSES = ["not_attempted", "consented", "generated", "verified", "refused"] as const;
const apaarCarriesId = (s: { apaar_status?: string; apaar_id?: string | null }) => !s.apaar_id || s.apaar_status === "generated" || s.apaar_status === "verified";
const APAAR_MSG = { message: "apaar_id can only be stored when apaar_status is generated or verified", path: ["apaar_id"] };

/**
 * `.strict()` is a DPDP control: an Aadhaar number (or any unknown field) is rejected outright rather than silently dropped.
 * PEN is the 11-digit UDISE+ id; APAAR is voluntary and never required for admission.
 */
const studentFields = {
  admission_no: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9/_-]*$/, "letters, digits, / - _ only"),
  full_name: z.string().trim().min(1).max(120),
  dob: isoDate.nullable().default(null),
  gender: z.enum(["male", "female", "other"]).nullable().default(null),
  blood_group: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).nullable().default(null),
  category: z.enum(["general", "obc", "sc", "st", "ews", "other"]).nullable().default(null),
  rte_beneficiary: z.boolean().default(false),
  pen_number: z.string().regex(/^\d{11}$/, "PEN is 11 digits").nullable().default(null),
  apaar_status: z.enum(APAAR_STATUSES).default("not_attempted"),
  apaar_id: z.string().regex(/^\d{12}$/, "APAAR ID is 12 digits").nullable().default(null),
  admission_date: isoDate.nullable().default(null),
  medical_notes: z.string().trim().max(2000).nullable().default(null),
  address_json: z.record(z.string(), z.string().max(200)).default({}),
};

export const guardianInput = z.object({
  id: uuid.optional(),
  full_name: z.string().trim().min(1).max(120).optional(),
  phone: phone.optional(),
  email: email.optional(),
  occupation: z.string().trim().max(80).optional(),
  relationship: z.enum(["father", "mother", "legal_guardian", "other"]).default("other"),
  can_pickup: z.boolean().default(true),
  receives_alerts: z.boolean().default(true),
}).strict()
  .refine((g) => g.id || g.full_name, { message: "guardian name is required unless an existing guardian id is given", path: ["full_name"] })
  .refine((g) => g.id || g.phone || g.email, { message: "a guardian phone or email is required", path: ["phone"] });

export const enrollmentInput = z.object({
  academic_session_id: uuid, section_id: uuid, roll_no: z.number().int().min(1).max(9999).nullable().default(null),
  enrollment_status: z.enum(["enrolled", "promoted", "detained", "transferred", "withdrawn"]).default("enrolled"),
}).strict();

export const studentCreate = z.object({
  student: z.object(studentFields).strict().refine(apaarCarriesId, APAAR_MSG),
  guardian: guardianInput,
  enrollment: enrollmentInput.pick({ academic_session_id: true, section_id: true, roll_no: true }).strict().optional(),
}).strict();

/** A patch must not inherit create-time defaults (they would silently overwrite untouched columns), so defaults are stripped first. */
const patchFields = Object.fromEntries(Object.entries(studentFields).map(([k, v]) => [k, v instanceof z.ZodDefault ? v.unwrap() : v])) as unknown as typeof studentFields;
export const studentPatch = z.object({
  ...patchFields,
  status: z.enum(["active", "alumni", "left", "transferred", "graduated", "withdrawn"]),
}).omit({ admission_no: true }).partial().strict().refine(apaarCarriesId, APAAR_MSG);

export const linkGuardianInput = guardianInput.extend({ is_primary: z.boolean().optional() });

export const studentFilters = z.object({
  academic_session_id: uuid.optional(), class_id: uuid.optional(), section_id: uuid.optional(),
  status: z.enum(["active", "alumni", "left", "transferred", "graduated", "withdrawn"]).optional(),
  apaar_status: z.enum(APAAR_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  /** Only narrows: the database intersects it with the caller's own campuses. */
  campus_id: uuid.optional(),
});
