import { z } from "zod";

export const HOUSE_ROLES = ["member", "prefect", "vice_captain", "captain"] as const;
export type HouseRole = (typeof HOUSE_ROLES)[number];

export const CLUB_CATEGORIES = [
  "sports",
  "arts",
  "stem",
  "debate",
  "music",
  "community",
  "other",
] as const;
export type ClubCategory = (typeof CLUB_CATEGORIES)[number];

export const EVENT_TYPES = [
  "sports_day",
  "annual_function",
  "competition",
  "exhibition",
  "club_activity",
  "inter_school",
  "academic",
  "cultural",
  "ceremony",
  "field_trip",
  "workshop",
  "other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_CALENDAR_TYPES = ["academic", "cultural"] as const;
export const EVENT_CATEGORIES = [
  "academic",
  "cultural",
  "sports",
  "arts",
  "competition",
  "ceremony",
  "field_trip",
  "workshop",
  "community",
  "other",
] as const;

export const EVENT_STATUSES = [
  "planned",
  "registration_open",
  "completed",
  "cancelled",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_POSITIONS = [
  "participant",
  "first",
  "second",
  "third",
  "special_mention",
] as const;
export type EventPosition = (typeof EVENT_POSITIONS)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const createHouseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color_hex: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, "Expected #RRGGBB hex color"),
  motto: z.string().trim().max(240).nullable().optional(),
  house_master_staff_id: z.string().uuid().nullable().optional(),
});

export const assignHouseMemberSchema = z.object({
  academic_session_id: z.string().uuid(),
  student_id: z.string().uuid(),
  role: z.enum(HOUSE_ROLES).default("member"),
});

export const awardHousePointsSchema = z.object({
  academic_session_id: z.string().uuid(),
  house_id: z.string().uuid(),
  student_id: z.string().uuid().nullable().optional(),
  event_id: z.string().uuid().nullable().optional(),
  points: z
    .number()
    .int()
    .min(-1000)
    .max(1000)
    .refine((n) => n !== 0, { message: "points must be non-zero" }),
  reason: z.string().trim().min(2).max(400),
});

export const createClubSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(CLUB_CATEGORIES),
  faculty_advisor_staff_id: z.string().uuid().nullable().optional(),
  max_members: z.number().int().positive().max(1000).nullable().optional(),
  is_active: z.boolean().default(true),
});

export const createEventSchema = z
  .object({
    academic_session_id: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    event_type: z.enum(EVENT_TYPES),
    starts_on: dateYmd,
    ends_on: dateYmd,
    venue: z.string().trim().max(160).nullable().optional(),
    status: z.enum(EVENT_STATUSES).default("planned"),
    coordinator_staff_id: z.string().uuid().nullable().optional(),
    organizer_staff_id: z.string().uuid().nullable().optional(),
    calendar_type: z.enum(EVENT_CALENDAR_TYPES).default("cultural"),
    category: z.enum(EVENT_CATEGORIES).default("other"),
    description: z.string().trim().max(5000).nullable().optional(),
    eligibility_json: z.object({
      student_ids: z.array(z.string().uuid()).max(500).optional(),
      class_ids: z.array(z.string().uuid()).max(100).optional(),
      section_ids: z.array(z.string().uuid()).max(500).optional(),
      staff_ids: z.array(z.string().uuid()).max(500).optional(),
    }).strict().default({}),
    max_participants: z.number().int().positive().max(100_000).nullable().optional(),
    waitlist_enabled: z.boolean().default(true),
    registration_opens_at: z.string().datetime({ offset: true }).nullable().optional(),
    registration_closes_at: z.string().datetime({ offset: true }).nullable().optional(),
    starts_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
    ends_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
    fee_amount_paise: z.number().int().min(0).max(100_000_000).default(0),
    requires_guardian_consent: z.boolean().default(true),
  })
  .refine((v) => v.ends_on >= v.starts_on, {
    message: "ends_on must be on or after starts_on",
    path: ["ends_on"],
  })
  .refine((v) => !v.registration_opens_at || !v.registration_closes_at || v.registration_closes_at >= v.registration_opens_at, {
    message: "registration_closes_at must be on or after registration_opens_at",
    path: ["registration_closes_at"],
  })
  .refine((v) => !v.starts_at || !v.ends_at || v.ends_at > v.starts_at, {
    message: "ends_at must be after starts_at",
    path: ["ends_at"],
  });

export const recordParticipationSchema = z.object({
  student_id: z.string().uuid().nullable().optional(),
  staff_id: z.string().uuid().nullable().optional(),
  house_id: z.string().uuid().nullable().optional(),
  club_id: z.string().uuid().nullable().optional(),
  role_or_category: z.string().trim().max(120).nullable().optional(),
  position_awarded: z.enum(EVENT_POSITIONS).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  idempotency_key: z.string().trim().min(8).max(120).regex(/^[A-Za-z0-9_.:-]+$/).optional(),
}).refine((value) => !(value.student_id && value.staff_id), {
  message: "A participant cannot be both a student and a staff member",
});

export const patchEventSchema = createEventSchema
  .omit({ academic_session_id: true, status: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one event field is required");

export const eventDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comments: z.string().trim().max(1000).nullable().optional(),
}).refine((value) => value.decision !== "rejected" || Boolean(value.comments?.trim()), {
  message: "Comments are required when rejecting an event",
  path: ["comments"],
});

export const cancelEventSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const eventConsentSchema = z.object({
  student_id: z.string().uuid(),
  action: z.enum(["granted", "revoked"]),
});

export const eventCheckInSchema = z.object({
  present: z.boolean().default(true),
});
