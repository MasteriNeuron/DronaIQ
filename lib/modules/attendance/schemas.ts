import { z } from "zod";
import { isoDate, uuid } from "../common";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "use HH:MM");
export const STUDENT_STATUSES = ["present", "absent", "late", "half_day", "excused"] as const;

const record = z.object({
  student_id: uuid,
  status: z.enum(STUDENT_STATUSES),
  arrival_time: time.nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
}).strict();

export const markInput = z.object({
  academic_session_id: uuid,
  section_id: uuid,
  attendance_date: isoDate,
  mode: z.enum(["daily", "period"]).default("daily"),
  period_no: z.number().int().min(1).max(12).optional(),
  subject_id: uuid.nullable().optional(),
  override_reason: z.string().trim().min(5).max(500).optional(),
  records: z.array(record).min(1).max(500),
}).strict()
  .refine((m) => m.mode === "daily" ? m.period_no === undefined : m.period_no !== undefined, { message: "period_no is required for period attendance and not allowed for daily", path: ["period_no"] });

export const dateQuery = z.object({ date: isoDate.optional() });
export const monthQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() });
export const pulseQuery = z.object({ date: isoDate.optional(), low_pct: z.coerce.number().min(1).max(100).default(85) });
export const chronicQuery = z.object({
  academic_session_id: uuid.optional(),
  threshold_pct: z.coerce.number().min(1).max(100).default(75),
  consecutive_days: z.coerce.number().int().min(2).max(30).default(3),
  min_days: z.coerce.number().int().min(1).max(200).default(5),
  as_of: isoDate.optional(),
});

const staffRecord = z.object({
  staff_id: uuid,
  status: z.enum(["present", "absent", "late", "half_day", "on_leave"]),
  check_in_at: z.iso.datetime({ offset: true }).nullable().optional(),
  check_out_at: z.iso.datetime({ offset: true }).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
}).strict();
export const staffMarkInput = z.object({ attendance_date: isoDate, records: z.array(staffRecord).min(1).max(500) }).strict();
export const staffListQuery = z.object({ date: isoDate.optional(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(), staff_id: uuid.optional() })
  .refine((q) => !(q.date && q.month), { message: "pass either date or month" });

export const mappingInput = z.object({
  device_sn: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/, "device serial number"),
  device_user_id: z.string().regex(/^[A-Za-z0-9]{1,24}$/, "device user id (PIN)"),
  entity_type: z.enum(["student", "staff"]),
  entity_id: uuid,
}).strict();

export const reconcileInput = z.object({ date: isoDate.optional(), cutoff: time.default("09:15") }).strict();
