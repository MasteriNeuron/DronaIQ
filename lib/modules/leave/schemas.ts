import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const LEAVE_TYPES = [
  "cl",
  "sl",
  "el",
  "maternity",
  "paternity",
  "lwp",
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type LeaveRequestStatus = (typeof LEAVE_REQUEST_STATUSES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const createLeavePolicySchema = z.object({
  academic_session_id: z.string().uuid(),
  leave_type: z.enum(LEAVE_TYPES),
  name: z.string().trim().min(1).max(120),
  annual_quota: z.number().min(0).max(365),
  max_carry_forward: z.number().min(0).max(365).default(0),
  requires_document_after_days: z.number().int().min(0).max(365).nullable().optional(),
  is_paid: z.boolean().default(true),
});

export const createLeaveRequestSchema = z
  .object({
    academic_session_id: z.string().uuid(),
    staff_id: z.string().uuid().optional(),
    leave_type: z.enum(LEAVE_TYPES),
    starts_on: dateYmd,
    ends_on: dateYmd,
    is_half_day: z.boolean().default(false),
    reason: z.string().trim().min(2).max(1000),
    attachment_storage_key: z
      .string()
      .trim()
      .refine((v) => isValidStorageKey(v), {
        message: "attachment_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
      })
      .nullable()
      .optional(),
  })
  .refine((v) => v.ends_on >= v.starts_on, {
    message: "ends_on must be on or after starts_on",
    path: ["ends_on"],
  })
  .refine((v) => !v.is_half_day || v.starts_on === v.ends_on, {
    message: "Half-day leave must have starts_on equal to ends_on",
    path: ["ends_on"],
  });

export const reviewLeaveRequestSchema = z.object({
  review_note: z.string().trim().max(500).nullable().optional(),
});
