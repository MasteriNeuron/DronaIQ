import { z } from "zod";

const uuid = z.string().uuid();
const when = z.string().datetime({ offset: true });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
export const VISIT_KINDS = ["walk_in", "appointment", "guardian", "contractor", "delivery", "vendor", "interview", "official"] as const;
export const VISITOR_TYPES = ["guest", "parent", "vendor", "interview_candidate", "government_official", "maintenance", "contractor", "delivery"] as const;
export const ID_PROOFS = ["driving_license", "pan", "voter_id", "passport", "school_id", "other"] as const;
export const PICKUP_METHODS = ["otp_verified", "guardian_in_person", "parent_phone_confirmed", "written_note_verified"] as const;
export const DOC_KINDS = ["id_proof", "work_permit", "insurance", "delivery_challan", "appointment_letter", "other"] as const;
export const VISIT_STATUSES = ["expected", "pending_host_approval", "checked_in", "checked_out", "denied", "cancelled"] as const;
const last4 = z.string().trim().regex(/^[A-Za-z0-9]{1,4}$/, "1 to 4 letters or digits (never the full number)");

export const idParam = uuid;
export const visitCreateSchema = z.object({
  visit_kind: z.enum(VISIT_KINDS).default("walk_in"),
  visitor_type: z.enum(VISITOR_TYPES).optional(),
  visitor_name: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().min(7).max(20).optional(),
  purpose: z.string().trim().min(2).max(500),
  campus_id: uuid.optional(),
  host_staff_id: uuid.optional(),
  student_id: uuid.optional(),
  guardian_id: uuid.optional(),
  company_name: z.string().trim().max(160).optional(),
  item_description: z.string().trim().max(300).optional(),
  access_zone: z.string().trim().max(80).optional(),
  vehicle_no: z.string().trim().max(30).optional(),
  id_proof_type: z.enum(ID_PROOFS).optional(),
  id_proof_last4: last4.optional(),
  expected_start: when.optional(),
  expected_end: when.optional(),
  valid_until: day.optional(),
}).strict();
export const checkInSchema = z.object({ id_proof_type: z.enum(ID_PROOFS).optional(), id_proof_last4: last4.optional(), badge_no: z.string().trim().max(30).optional(), vehicle_no: z.string().trim().max(30).optional() }).strict();
export const decideSchema = z.object({ decision: z.enum(["approve", "deny"]), note: z.string().trim().max(500).optional(), badge_no: z.string().trim().max(30).optional() }).strict();
export const cancelSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
export const rescheduleSchema = z.object({ expected_start: when, expected_end: when.optional() }).strict();
export const docLinkSchema = z.object({ document_id: uuid, doc_kind: z.enum(DOC_KINDS), label: z.string().trim().min(1).max(160) }).strict();
export const verifyPassSchema = z.object({ code: z.string().trim().min(4).max(16) }).strict();
export const visitListQuery = z.object({
  q: z.string().trim().max(80).optional(), status: z.enum(VISIT_STATUSES).optional(), visit_kind: z.enum(VISIT_KINDS).optional(), campus_id: uuid.optional(), host_staff_id: uuid.optional(),
  from: day.optional(), to: day.optional(), limit: z.coerce.number().int().min(1).max(200).optional(), offset: z.coerce.number().int().min(0).max(100000).optional(),
});
export const hostQuery = z.object({ q: z.string().trim().max(60).optional(), campus_id: uuid.optional() });
export const studentQuery = z.object({ q: z.string().trim().min(2).max(60) });
export const campusQuery = z.object({ campus_id: uuid.optional() });
export const analyticsQuery = z.object({ from: day.optional(), to: day.optional(), campus_id: uuid.optional() });
export const auditQuery = z.object({ action: z.string().trim().max(60).optional(), from: day.optional(), to: day.optional(), limit: z.coerce.number().int().min(1).max(200).optional(), offset: z.coerce.number().int().min(0).optional() });
export const restrictionSchema = z.object({
  person_name: z.string().trim().min(2).max(160), phone: z.string().trim().min(7).max(20).optional(), id_proof_last4: last4.optional(),
  level: z.enum(["blocked", "restricted", "watch"]), reason: z.string().trim().min(3).max(500), campus_id: uuid.optional(), valid_until: day.optional(),
}).strict();
export const restrictionStatusQuery = z.object({ status: z.enum(["active", "lifted"]).optional() });
export const liftSchema = z.object({ note: z.string().trim().max(300).optional() }).strict();
export const pickupRequestSchema = z.object({
  student_id: uuid, guardian_id: uuid.optional(), authorization_id: uuid.optional(),
  reason: z.string().trim().min(2).max(500), verification_method: z.enum(PICKUP_METHODS).default("otp_verified"),
}).strict().refine((v) => Boolean(v.guardian_id) !== Boolean(v.authorization_id), { message: "choose exactly one person to collect the student" });
export const pickupDecideSchema = z.object({ decision: z.enum(["approve", "deny"]) }).strict();
export const handoverSchema = z.object({ otp: z.string().trim().regex(/^\d{4,8}$/, "the code is 4 to 8 digits").optional(), id_checked: z.boolean().optional() }).strict();
export const pickupListQuery = z.object({ status: z.enum(["pending_approval", "approved", "exited", "cancelled", "denied"]).optional(), day: day.optional(), campus_id: uuid.optional() });
export const pickupCandidatesQuery = z.object({ student_id: uuid });
export const emergencyMarkSchema = z.object({ state: z.enum(["accounted", "missing", "clear"]) }).strict();
