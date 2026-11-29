import { z } from "zod";

export const CALENDAR_EVENT_TYPES = [
  "holiday",
  "restricted_holiday",
  "exam",
  "ptm",
  "event",
  "vacation",
  "working_saturday",
  "half_day",
] as const;

export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

export const CALENDAR_AUDIENCES = ["all", "staff", "students", "parents"] as const;
export type CalendarAudience = (typeof CALENDAR_AUDIENCES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");
const timeHm = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Expected HH:MM time");

export const upsertCalendarPolicySchema = z.object({
  academic_year_label: z.string().trim().min(4).max(20),
  weekly_off_days: z.array(z.number().int().min(0).max(6)).max(7).default([0]),
  off_saturdays: z.array(z.number().int().min(1).max(5)).max(5).default([2, 4]),
  default_start_time: timeHm.default("08:00"),
  default_end_time: timeHm.default("14:00"),
  rotate_ics_token: z.boolean().optional(),
});

export const createCalendarEventSchema = z
  .object({
    academic_year_label: z.string().trim().min(4).max(20),
    title: z.string().trim().min(1).max(200),
    title_hi: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    event_type: z.enum(CALENDAR_EVENT_TYPES),
    starts_on: dateYmd,
    ends_on: dateYmd,
    is_school_closed: z.boolean().default(false),
    audience: z.enum(CALENDAR_AUDIENCES).default("all"),
    target_tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  })
  .refine((v) => v.ends_on >= v.starts_on, {
    message: "ends_on must be on or after starts_on",
    path: ["ends_on"],
  });

export const patchCalendarEventSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    title_hi: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    event_type: z.enum(CALENDAR_EVENT_TYPES).optional(),
    starts_on: dateYmd.optional(),
    ends_on: dateYmd.optional(),
    is_school_closed: z.boolean().optional(),
    audience: z.enum(CALENDAR_AUDIENCES).optional(),
    target_tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  })
  .refine((v) => !v.starts_on || !v.ends_on || v.ends_on >= v.starts_on, {
    message: "ends_on must be on or after starts_on",
    path: ["ends_on"],
  });

export const workingDaysQuerySchema = z
  .object({
    from: dateYmd,
    to: dateYmd,
    academic_year: z.string().trim().min(4).max(20).optional(),
  })
  .refine((v) => v.to >= v.from, {
    message: "to must be on or after from",
    path: ["to"],
  });

export const seedNationalHolidaysSchema = z.object({
  academic_year_label: z.string().trim().min(4).max(20),
});
