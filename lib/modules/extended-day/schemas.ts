import { z } from "zod";

const uuid = z.string().uuid();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
const timeStr = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Expected HH:MM");
const idemKey = z.string().min(8).max(100);

export const EXT_DUTY_ROLES = [
  "coordinator",
  "programme_manager",
  "instructor",
  "supervisor",
  "finance_viewer",
] as const;

export const EXT_CATEGORIES = [
  "before_school",
  "after_school",
  "club_extended",
  "holiday",
  "enrichment",
  "special_period",
] as const;

export const EXT_PROGRAMME_STATUSES = [
  "draft",
  "published",
  "paused",
  "closed",
  "archived",
] as const;

export const EXT_SESSION_STATUSES = [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;

export const EXT_ATTENDANCE_STATUSES = [
  "expected",
  "present",
  "late",
  "absent",
  "checked_out",
  "early_departure",
] as const;

export const dutyAssignSchema = z.object({
  user_id: uuid,
  role: z.enum(EXT_DUTY_ROLES),
  campus_id: uuid.nullable().optional(),
});

export const programmeSaveSchema = z.object({
  id: uuid.optional(),
  campus_id: uuid,
  club_id: uuid.nullable().optional(),
  code: z.string().min(2).max(40),
  title: z.string().min(2).max(160),
  category: z.enum(EXT_CATEGORIES),
  description: z.string().max(2000).nullable().optional(),
  age_min: z.number().int().min(2).max(25).nullable().optional(),
  age_max: z.number().int().min(2).max(25).nullable().optional(),
  grade_min: z.string().max(30).nullable().optional(),
  grade_max: z.string().max(30).nullable().optional(),
  capacity: z.number().int().min(1).max(500),
  waitlist_enabled: z.boolean().optional(),
  waitlist_limit: z.number().int().min(0).max(500).optional(),
  min_staff_ratio: z.number().int().min(1).max(60).optional(),
  fee_amount_paise: z.number().int().min(0).max(100_000_000).optional(),
  billing_cycle: z.enum(["one_time", "monthly", "term", "per_session"]).optional(),
  allow_overlap: z.boolean().optional(),
  requires_approval: z.boolean().optional(),
  starts_on: dateStr,
  ends_on: dateStr,
  schedule_summary: z.string().max(300).nullable().optional(),
  venue_location_id: uuid.nullable().optional(),
  venue_label: z.string().max(160).nullable().optional(),
});

export const programmeStatusSchema = z.object({
  status: z.enum(EXT_PROGRAMME_STATUSES),
});

export const clubLinkSaveSchema = z.object({
  club_id: uuid,
  programme_id: uuid,
  lead_instructor_user_id: uuid.nullable().optional(),
  recurrence_rule: z.string().max(240).nullable().optional(),
});

export const enrolSchema = z.object({
  programme_id: uuid,
  student_id: uuid,
  idempotency_key: idemKey,
  auto_approve: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export const enrolmentDecideSchema = z.object({
  approve: z.boolean(),
  reason: z.string().max(500).nullable().optional(),
});

export const enrolmentTransferSchema = z.object({
  target_programme_id: uuid,
  reason: z.string().max(500).nullable().optional(),
});

export const enrolmentCancelSchema = z.object({
  status: z.enum(["cancelled", "withdrawn"]),
  reason: z.string().min(2).max(500),
});

export const sessionCreateSchema = z.object({
  programme_id: uuid,
  title: z.string().min(2).max(160),
  session_date: dateStr,
  starts_at: timeStr,
  ends_at: timeStr,
  venue_location_id: uuid.nullable().optional(),
  venue_label: z.string().max(160).nullable().optional(),
  min_staff_required: z.number().int().min(1).max(50).optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export const sessionStatusSchema = z.object({
  status: z.enum(EXT_SESSION_STATUSES),
  reason: z.string().max(500).nullable().optional(),
});

export const staffAssignSchema = z.object({
  programme_id: uuid,
  session_id: uuid.nullable().optional(),
  staff_user_id: uuid,
  role: z.enum(["instructor", "supervisor", "coordinator", "substitute"]),
  is_substitute: z.boolean().optional(),
  availability_note: z.string().max(400).nullable().optional(),
});

export const pickupAuthSaveSchema = z.object({
  student_id: uuid,
  campus_id: uuid,
  guardian_id: uuid.nullable().optional(),
  person_name: z.string().min(2).max(120),
  relationship: z.string().min(2).max(60),
  phone: z.string().max(30).nullable().optional(),
  id_document_ref: z.string().max(80).nullable().optional(),
  restricted: z.boolean().optional(),
  restriction_note: z.string().max(500).nullable().optional(),
  valid_from: dateStr.optional(),
  valid_until: dateStr.nullable().optional(),
});

export const checkinSchema = z.object({
  session_id: uuid,
  student_id: uuid,
  status: z.enum(["present", "late"]).optional(),
  notes: z.string().max(500).nullable().optional(),
  idempotency_key: idemKey,
});

export const checkoutSchema = z.object({
  session_id: uuid,
  student_id: uuid,
  authorisation_id: uuid.nullable().optional(),
  guardian_id: uuid.nullable().optional(),
  verification_method: z
    .enum(["guardian_id_check", "authorisation_code", "reception_handover", "pickup_card"])
    .optional(),
  id_last4: z.string().max(10).nullable().optional(),
  reception_handover_id: uuid.nullable().optional(),
  early_departure: z.boolean().optional(),
  notes: z.string().max(500).nullable().optional(),
  idempotency_key: idemKey,
});

export const attendanceMarkSchema = z.object({
  session_id: uuid,
  student_id: uuid,
  status: z.enum(["expected", "present", "late", "absent", "checked_out", "early_departure"]),
  notes: z.string().max(500).nullable().optional(),
});

export const attendanceCorrectSchema = z.object({
  status: z.enum(EXT_ATTENDANCE_STATUSES),
  reason: z.string().min(5).max(500),
});

export const billingCreateSchema = z.object({
  enrolment_id: uuid,
  m11_invoice_id: uuid.nullable().optional(),
  gross_paise: z.number().int().min(0).optional(),
  discount_paise: z.number().int().min(0).optional(),
  concession_reason: z.string().max(400).nullable().optional(),
});

export const billingRefundRequestSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const billingRefundDecideSchema = z.object({
  approve: z.boolean(),
});

export const notifyProgrammeSchema = z.object({
  programme_id: uuid,
  session_id: uuid.nullable().optional(),
  kind: z.enum(["announcement", "cancellation", "reschedule", "pickup_reminder"]).optional(),
  title: z.string().min(3).max(160),
  body: z.string().min(3).max(2000),
});
