import { z } from "zod";

// ---------------------------------------------------------------------------
// Grading scale band
// ---------------------------------------------------------------------------

export const gradingBandSchema = z.object({
  grade: z.string().trim().min(1).max(10),
  min_pct: z.number().min(0).max(100),
  max_pct: z.number().min(0).max(100),
  grade_point: z.number().min(0).max(10).optional(),
  remark: z.string().trim().max(120).optional(),
});

export type GradingBand = z.infer<typeof gradingBandSchema>;

// ---------------------------------------------------------------------------
// Grading scales
// ---------------------------------------------------------------------------

export const createGradingScaleSchema = z.object({
  name: z.string().trim().min(1).max(200),
  is_default: z.boolean().default(false),
  bands_json: z.array(gradingBandSchema).min(1).max(30),
});

// ---------------------------------------------------------------------------
// Exam terms
// ---------------------------------------------------------------------------

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const createExamTermSchema = z
  .object({
    academic_session_id: z.string().uuid(),
    grading_scale_id: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(200),
    term_code: z.string().trim().min(1).max(30),
    weightage_pct: z.number().min(0.01).max(100).default(100),
    starts_on: dateYmd.nullable().optional(),
    ends_on: dateYmd.nullable().optional(),
  })
  .refine(
    (v) => !v.starts_on || !v.ends_on || v.ends_on >= v.starts_on,
    { message: "ends_on must be on or after starts_on", path: ["ends_on"] },
  );

export const patchExamTermSchema = z
  .object({
    grading_scale_id: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    term_code: z.string().trim().min(1).max(30).optional(),
    weightage_pct: z.number().min(0.01).max(100).optional(),
    starts_on: dateYmd.nullable().optional(),
    ends_on: dateYmd.nullable().optional(),
    status: z
      .enum(["draft", "scheduled", "marks_entry", "moderated", "published", "locked"])
      .optional(),
  })
  .refine(
    (v) => !v.starts_on || !v.ends_on || v.ends_on >= v.starts_on,
    { message: "ends_on must be on or after starts_on", path: ["ends_on"] },
  );

// ---------------------------------------------------------------------------
// Exam schedules
// ---------------------------------------------------------------------------

const timeHm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24-hour) time");

export const createExamScheduleSchema = z
  .object({
    exam_term_id: z.string().uuid().optional(),
    class_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    exam_date: dateYmd.nullable().optional(),
    start_time: timeHm.nullable().optional(),
    duration_minutes: z.number().int().min(1).max(600).nullable().optional(),
    max_theory_marks: z.number().min(0).max(999).default(80),
    max_internal_marks: z.number().min(0).max(999).default(20),
    pass_marks: z.number().min(0).max(999).default(33),
    is_graded_only: z.boolean().default(false),
  })
  .refine(
    (v) => v.pass_marks <= v.max_theory_marks + v.max_internal_marks,
    { message: "pass_marks cannot exceed max_theory_marks + max_internal_marks", path: ["pass_marks"] },
  );

// ---------------------------------------------------------------------------
// Marks entry (batch array)
// ---------------------------------------------------------------------------

const markEntrySchema = z.object({
  student_id: z.string().uuid(),
  section_id: z.string().uuid(),
  theory_marks: z.number().min(0).nullable().optional(),
  internal_marks: z.number().min(0).nullable().optional(),
  attendance_flag: z.enum(["present", "absent", "medical_exempt"]).default("present"),
  remarks: z.string().trim().max(500).nullable().optional(),
});

export type MarkEntryInput = z.infer<typeof markEntrySchema>;

export const createExamMarksSchema = z.object({
  exam_schedule_id: z.string().uuid().optional(),
  marks: z.array(markEntrySchema).min(1).max(200),
});

// ---------------------------------------------------------------------------
// Publish report cards
// ---------------------------------------------------------------------------

export const publishReportCardsSchema = z.object({
  section_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
});
