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

const eligibilitySchema = z.object({
  student_ids: z.array(z.string().uuid()).max(500).optional(),
  class_ids: z.array(z.string().uuid()).max(100).optional(),
  section_ids: z.array(z.string().uuid()).max(500).optional(),
  staff_ids: z.array(z.string().uuid()).max(500).optional(),
}).strict();

export const EVENT_VISIBILITIES = ["school", "eligible", "staff"] as const;
export const REMINDER_DAYS = [0, 1, 2, 3, 5, 7, 14, 30] as const;

// The fields an event is made of. Defaults are added for a new event only: a partial update must not reset a field it did not name.
const eventShape = {
  title: z.string().trim().min(1).max(200),
  event_type: z.enum(EVENT_TYPES),
  starts_on: dateYmd,
  ends_on: dateYmd,
  venue: z.string().trim().max(160).nullable().optional(),
  coordinator_staff_id: z.string().uuid().nullable().optional(),
  organizer_staff_id: z.string().uuid().nullable().optional(),
  calendar_type: z.enum(EVENT_CALENDAR_TYPES),
  category: z.enum(EVENT_CATEGORIES),
  description: z.string().trim().max(5000).nullable().optional(),
  eligibility_json: eligibilitySchema,
  max_participants: z.number().int().positive().max(100_000).nullable().optional(),
  waitlist_enabled: z.boolean(),
  registration_opens_at: z.string().datetime({ offset: true }).nullable().optional(),
  registration_closes_at: z.string().datetime({ offset: true }).nullable().optional(),
  starts_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  ends_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  fee_amount_paise: z.number().int().min(0).max(100_000_000),
  requires_guardian_consent: z.boolean(),
  campus_id: z.string().uuid().nullable().optional(),
  visibility: z.enum(EVENT_VISIBILITIES),
  reminder_days: z.array(z.number().int().refine((d) => (REMINDER_DAYS as readonly number[]).includes(d), 'Choose 0, 1, 2, 3, 5, 7, 14 or 30 days')).max(5).optional(),
};

type EventTimes = {
  starts_on?: string; ends_on?: string; registration_opens_at?: string | null; registration_closes_at?: string | null; starts_at?: string | null; ends_at?: string | null;
};
const checkEventTimes = (v: EventTimes, ctx: z.RefinementCtx) => {
  if (v.starts_on && v.ends_on && v.ends_on < v.starts_on) ctx.addIssue({ code: "custom", message: "ends_on must be on or after starts_on", path: ["ends_on"] });
  if (v.registration_opens_at && v.registration_closes_at && v.registration_closes_at < v.registration_opens_at) {
    ctx.addIssue({ code: "custom", message: "registration_closes_at must be on or after registration_opens_at", path: ["registration_closes_at"] });
  }
  if (v.starts_at && v.ends_at && v.ends_at <= v.starts_at) ctx.addIssue({ code: "custom", message: "ends_at must be after starts_at", path: ["ends_at"] });
};

export const createEventSchema = z
  .object({
    ...eventShape,
    academic_session_id: z.string().uuid(),
    status: z.enum(EVENT_STATUSES).default("planned"),
    calendar_type: eventShape.calendar_type.default("cultural"),
    category: eventShape.category.default("other"),
    eligibility_json: eventShape.eligibility_json.default({}),
    waitlist_enabled: eventShape.waitlist_enabled.default(true),
    fee_amount_paise: eventShape.fee_amount_paise.default(0),
    requires_guardian_consent: eventShape.requires_guardian_consent.default(true),
    visibility: eventShape.visibility.default("school"),
  })
  .superRefine(checkEventTimes);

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

export const patchEventSchema = z
  .object({ ...eventShape, expected_version: z.number().int().positive().optional() })
  .partial()
  .superRefine(checkEventTimes)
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

const idemKey = z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/);

export const eventResourceSchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["room", "equipment", "library", "transport", "refreshment", "staff_support", "other"]).optional(),
  label: z.string().trim().min(2).max(160).optional(),
  quantity: z.number().int().min(1).max(100_000).optional(),
  facility_location_id: z.string().uuid().nullable().optional(),
  library_book_id: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  expected_version: z.number().int().positive().optional(),
}).refine((v) => v.id || (v.kind && v.label), { message: "kind and label are required for a new resource" });

export const eventResourceDecisionSchema = z.object({
  decision: z.enum(["confirm", "reject", "release"]),
  note: z.string().trim().max(500).nullable().optional(),
}).refine((v) => v.decision !== "reject" || Boolean(v.note && v.note.length >= 3), { message: "A reason is required to reject", path: ["note"] });

export const eventBudgetLineSchema = z.object({
  id: z.string().uuid().optional(),
  category: z.enum(["venue", "equipment", "printing", "refreshment", "prizes", "transport", "honorarium", "other"]).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  planned_paise: z.number().int().min(0).max(10_000_000_000).optional(),
  actual_paise: z.number().int().min(0).max(10_000_000_000).optional(),
}).refine((v) => v.id || (v.category && v.planned_paise !== undefined), { message: "category and planned_paise are required for a new line" });

export const eventBudgetDecisionSchema = z.object({
  action: z.enum(["submit", "approve", "reject"]),
  note: z.string().trim().max(300).nullable().optional(),
}).refine((v) => v.action !== "reject" || Boolean(v.note && v.note.length >= 5), { message: "A reason is required to reject", path: ["note"] });

export const eventSupportSchema = z.object({
  kind: z.enum(["facilities", "medical"]),
  idempotency_key: idemKey,
  note: z.string().trim().max(500).nullable().optional(),
  location_id: z.string().uuid().nullable().optional(),
  category: z.enum(["electrical", "plumbing", "civil", "hvac", "it_av", "furniture", "cleaning", "safety", "grounds", "other"]).optional(),
});

export const eventGuestSchema = z.object({
  idempotency_key: idemKey,
  full_name: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(20),
  organisation: z.string().trim().max(160).nullable().optional(),
  purpose: z.string().trim().max(200).nullable().optional(),
});

export const eventRemindersSchema = z.object({ on: dateYmd.optional() });

export const eventAuditQuerySchema = z.object({
  event_id: z.string().uuid().optional(),
  actor_id: z.string().uuid().optional(),
  action: z.string().trim().max(80).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});
