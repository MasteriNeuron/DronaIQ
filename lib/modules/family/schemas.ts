import { z } from "zod";

export const studentQuery = z.object({ student_id: z.string().uuid() }).strict();
export const leaveCreateSchema = z.object({
  student_id: z.string().uuid(),
  from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD"),
  to_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD"),
  reason: z.string().trim().min(3).max(500),
  idempotency_key: z.string().trim().min(8).max(100).optional(),
}).strict();
export const leaveDecideSchema = z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }).strict();
export const leaveReviewQuery = z.object({ status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional() });
