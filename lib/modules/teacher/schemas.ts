import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
export const lessonPlanSchema = z.object({
  id: z.string().uuid().nullish(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  plan_date: date,
  period_no: z.number().int().min(1).max(12).nullish(),
  title: z.string().trim().min(3).max(200),
  objectives: z.string().trim().min(3).max(4000),
  activities: z.string().trim().max(8000).nullish(),
  resources: z.string().trim().max(4000).nullish(),
  homework_note: z.string().trim().max(2000).nullish(),
  expected_version: z.number().int().min(1).nullish(),
}).strict();
export const lessonPlanDecideSchema = z.object({ decision: z.enum(["approved", "returned"]), note: z.string().trim().max(1000).optional() }).strict();
export const lessonPlanListQuery = z.object({ from: date.optional(), to: date.optional(), status: z.enum(["draft", "submitted", "approved", "returned"]).optional() });
export const reviewQuery = z.object({ status: z.enum(["submitted", "approved", "returned"]).optional() });
export const idParam = z.string().uuid();
export const dayQuery = date.optional();
