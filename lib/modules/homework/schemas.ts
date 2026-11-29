import { z } from "zod";
import { isValidStorageKey } from "./engine";

export const HOMEWORK_STATUSES = ["draft", "published", "closed", "archived"] as const;
export type HomeworkStatus = (typeof HOMEWORK_STATUSES)[number];

export const SUBMISSION_STATUSES = ["submitted", "graded", "returned", "resubmitted"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const homeworkAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  storage_key: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .refine((v) => isValidStorageKey(v), {
      message: "storage_key must be a safe internal B2 object key (no URLs or path traversal)",
    }),
  mime_type: z.string().trim().min(3).max(120),
  size_bytes: z.number().int().positive().max(25 * 1024 * 1024),
});

export type HomeworkAttachment = z.infer<typeof homeworkAttachmentSchema>;

export const createHomeworkSchema = z.object({
  academic_session_id: z.string().uuid(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  assigned_by_staff_id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(250),
  title_hi: z.string().trim().max(250).nullable().optional(),
  instructions: z.string().trim().min(1).max(20_000),
  instructions_hi: z.string().trim().max(20_000).nullable().optional(),
  attachments_json: z.array(homeworkAttachmentSchema).max(10).default([]),
  assigned_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  due_at: z.string().datetime(),
  max_marks: z.number().min(0).max(1000).nullable().optional(),
  allow_late_submission: z.boolean().default(true),
  status: z.enum(HOMEWORK_STATUSES).default("published"),
});

export const patchHomeworkSchema = createHomeworkSchema.partial();

export const submitHomeworkSchema = z
  .object({
    student_id: z.string().uuid().optional(),
    submission_text: z.string().trim().max(20_000).nullable().optional(),
    attachments_json: z.array(homeworkAttachmentSchema).max(10).default([]),
  })
  .refine((v) => Boolean(v.submission_text?.trim()) || v.attachments_json.length > 0, {
    message: "Either submission_text or at least one attachment is required",
  });

export const gradeSubmissionSchema = z.object({
  status: z.enum(["graded", "returned"]).default("graded"),
  marks_awarded: z.number().min(0).max(1000).nullable().optional(),
  teacher_feedback: z.string().trim().max(4000).nullable().optional(),
});
