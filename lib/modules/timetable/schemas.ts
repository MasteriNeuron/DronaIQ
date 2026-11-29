import { z } from "zod";

export const BELL_PERIOD_KINDS = ["class", "break", "assembly", "lunch"] as const;
export type BellPeriodKind = (typeof BELL_PERIOD_KINDS)[number];

const timeHm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24-hour) time");
const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const bellPeriodSchema = z.object({
  period_no: z.number().int().min(1).max(15),
  label: z.string().trim().min(1).max(80),
  kind: z.enum(BELL_PERIOD_KINDS),
  start_time: timeHm,
  end_time: timeHm,
});

export type BellPeriod = z.infer<typeof bellPeriodSchema>;

export const createBellScheduleSchema = z.object({
  wing_id: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(120),
  is_active: z.boolean().default(true),
  periods_json: z.array(bellPeriodSchema).min(1).max(15),
});

export const createTimetableSlotSchema = z.object({
  academic_session_id: z.string().uuid(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  staff_id: z.string().uuid(),
  day_of_week: z.number().int().min(1).max(6),
  period_no: z.number().int().min(1).max(12),
  room_label: z.string().trim().min(1).max(60).nullable().optional(),
  is_active: z.boolean().default(true),
});

export const patchTimetableSlotSchema = z.object({
  subject_id: z.string().uuid().optional(),
  staff_id: z.string().uuid().optional(),
  day_of_week: z.number().int().min(1).max(6).optional(),
  period_no: z.number().int().min(1).max(12).optional(),
  room_label: z.string().trim().min(1).max(60).nullable().optional(),
  is_active: z.boolean().optional(),
});

export const suggestSubstitutionsSchema = z.object({
  date: dateYmd,
  absent_staff_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
});

export const createSubstitutionSchema = z
  .object({
    timetable_slot_id: z.string().uuid(),
    substitution_date: dateYmd,
    absent_staff_id: z.string().uuid(),
    substitute_staff_id: z.string().uuid(),
    reason: z.string().trim().max(300).nullable().optional(),
  })
  .refine((v) => v.absent_staff_id !== v.substitute_staff_id, {
    message: "substitute_staff_id must differ from absent_staff_id",
    path: ["substitute_staff_id"],
  });
