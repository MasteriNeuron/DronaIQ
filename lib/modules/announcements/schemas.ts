import { z } from "zod";
import { isValidStorageKey } from "../homework/engine";

export const ANNOUNCEMENT_CATEGORIES = [
  "general",
  "academic",
  "exam",
  "fee",
  "transport",
  "holiday",
  "emergency",
] as const;

export const ANNOUNCEMENT_PRIORITIES = ["normal", "important", "urgent"] as const;
export const ANNOUNCEMENT_STATUSES = ["draft", "scheduled", "published", "archived"] as const;

export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

/**
 * Validated attachment metadata: strictly storage_key (never raw http/https URLs).
 */
export const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  storage_key: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .refine((v) => isValidStorageKey(v), {
      message: "storage_key must be an internal object key, not a raw URL or path traversal",
    }),
  mime_type: z.string().trim().min(3).max(120),
  size_bytes: z.number().int().positive().max(25 * 1024 * 1024),
});

export type AnnouncementAttachment = z.infer<typeof attachmentSchema>;

export const createAnnouncementSchema = z.object({
  circular_no: z.string().trim().max(60).nullable().optional(),
  title: z.string().trim().min(1).max(250),
  title_hi: z.string().trim().max(250).nullable().optional(),
  body: z.string().trim().min(1).max(20_000),
  body_hi: z.string().trim().max(20_000).nullable().optional(),
  category: z.enum(ANNOUNCEMENT_CATEGORIES).default("general"),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).default("normal"),
  audience_roles: z.array(z.string().trim().min(1).max(40)).min(1).max(10).default(["all"]),
  target_tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  attachments_json: z.array(attachmentSchema).max(10).default([]),
  requires_acknowledgement: z.boolean().default(false),
  is_pinned: z.boolean().default(false),
  publish_at: z.string().datetime().optional(),
  expires_at: z.string().datetime().nullable().optional(),
  status: z.enum(ANNOUNCEMENT_STATUSES).default("draft"),
});

export const patchAnnouncementSchema = createAnnouncementSchema.partial();

export const acknowledgeAnnouncementSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
});
