import { z } from "zod";

export const ROUNDING_MODES = ["half_up", "half_even", "floor", "ceil"] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export const RESULT_STATUSES = [
  "pass",
  "fail",
  "compartment",
  "incomplete",
  "withheld",
  "exempt",
  "needs_improvement",
] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const BATCH_STATUSES = [
  "draft",
  "processing",
  "in_review",
  "moderation_requested",
  "approved",
  "published",
  "superseded",
  "rejected",
  "cancelled",
] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const policyGradingBandSchema = z.object({
  grade: z.string().trim().min(1).max(12),
  min_pct: z.number().min(0).max(100),
  max_pct: z.number().min(0).max(100),
  grade_point: z.number().min(0).max(10).nullable().optional(),
  description: z.string().trim().max(120).optional(),
}).refine((b) => b.min_pct <= b.max_pct, { message: "min_pct must be <= max_pct" });

export type PolicyGradingBand = z.infer<typeof policyGradingBandSchema>;

export const componentWeightSchema = z.object({
  key: z.string().trim().min(1).max(32),
  label: z.string().trim().min(1).max(80).optional(),
  weight_pct: z.number().gt(0).max(100),
});

export type ComponentWeight = z.infer<typeof componentWeightSchema>;

export const createResultPolicySchema = z.object({
  policy_code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,48}$/),
  name: z.string().trim().min(2).max(160),
  campus_code: z.string().trim().max(32).default(""),
  academic_session_id: z.string().uuid().optional(),
  exam_term_id: z.string().uuid().optional(),
  class_id: z.string().uuid().optional(),
  subject_id: z.string().uuid().optional(),
  component_weights_json: z.array(componentWeightSchema).default([]),
  grading_bands_json: z.array(policyGradingBandSchema).min(1).max(30),
  rounding_mode: z.enum(ROUNDING_MODES).default("half_up"),
  precision_digits: z.number().int().min(0).max(2).default(2),
  pass_percentage: z.number().min(0).max(100).nullable().optional(),
  subject_min_pass_pct: z.number().min(0).max(100).nullable().optional(),
  max_compartment_subjects: z.number().int().min(0).max(20).default(0),
  require_attendance_min_pct: z.number().min(0).max(100).nullable().optional(),
  exclude_exempt_from_total: z.boolean().default(true),
  requires_maker_checker: z.boolean().default(true),
}).strict();

/**
 * Exact consumer schema mirroring Module 9's producer RPC `request_exam_results_handoff`
 * on branch `feat/m09-examinations-agent02` (migration 20261219000048).
 */
export const examResultsHandoffCandidateSchema = z.object({
  student_id: z.string().uuid(),
  section_id: z.string().uuid(),
  theory_marks: z.number().min(0).nullable(),
  internal_marks: z.number().min(0).nullable(),
  total_marks: z.number().min(0).nullable(),
  attendance_flag: z.enum(["present", "absent", "medical_exempt", "withheld"]).default("present"),
  mark_version: z.number().int().min(1),
  verification_status: z.enum(["entered", "verified", "moderated", "rejected", "approved", "exempt"]),
  moderation_ids: z.array(z.string().uuid()).default([]),
});

export const examResultsHandoffV1PayloadSchema = z.object({
  contract: z.literal("exam-results-handoff.v1"),
  tenant_id: z.string().uuid(),
  exam_term_id: z.string().uuid(),
  term_code: z.string().trim().min(1),
  exam_category: z.string().trim().min(1).optional(),
  academic_session_id: z.string().uuid(),
  grading_scale_id: z.string().uuid().nullable().optional(),
  exam_schedule_id: z.string().uuid(),
  class_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  max_theory_marks: z.number().min(0),
  max_internal_marks: z.number().min(0),
  pass_marks: z.number().min(0).nullable().optional(),
  is_graded_only: z.boolean().default(false),
  lock: z.object({
    lock_id: z.string().uuid(),
    level: z.literal("final"),
  }),
  candidates: z.array(examResultsHandoffCandidateSchema).max(1000),
});

export const ingestHandoffEnvelopeSchema = z.object({
  handoff_id: z.string().uuid().optional(),
  source_version: z.number().int().min(1),
  payload_sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  campus_code: z.string().trim().max(32).default(""),
  idempotency_key: z.string().trim().min(4).max(200).optional(),
  payload: examResultsHandoffV1PayloadSchema,
  ack_upstream: z.boolean().default(false),
}).strict();

export const createResultBatchSchema = z.object({
  idempotency_key: z.string().trim().min(4).max(160),
  academic_session_id: z.string().uuid(),
  exam_term_id: z.string().uuid(),
  class_id: z.string().uuid(),
  section_id: z.string().uuid(),
  campus_code: z.string().trim().max(32).default(""),
  policy_version_id: z.string().uuid(),
  source_handoff_ids: z.array(z.string().uuid()).default([]),
  correlation_id: z.string().trim().max(128).optional(),
}).strict();

export const createAmendmentBatchSchema = z.object({
  idempotency_key: z.string().trim().min(4).max(160),
  amendment_reason: z.string().trim().min(5).max(500),
  policy_version_id: z.string().uuid().optional(),
  source_handoff_ids: z.array(z.string().uuid()).optional(),
  correlation_id: z.string().trim().max(128).optional(),
}).strict();

export const moderationProposalSchema = z.object({
  student_id: z.string().uuid().optional(),
  subject_id: z.string().uuid().optional(),
  scope: z.enum(["class", "subject", "student"]),
  proposal_type: z.enum(["grace_marks", "scaling", "remark_override", "status_override", "withhold"]),
  proposed_delta: z.number().min(-100).max(100).optional(),
  proposed_value: z.string().trim().max(500).optional(),
  reason: z.string().trim().min(3).max(500),
  expected_optimistic_version: z.number().int().min(1).optional(),
}).strict();

export const moderationDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decision_reason: z.string().trim().min(3).max(500),
}).strict();

export const updateRemarksSchema = z.object({
  student_id: z.string().uuid(),
  teacher_remarks: z.string().trim().max(600).nullable().optional(),
  principal_remarks: z.string().trim().max(600).nullable().optional(),
  expected_optimistic_version: z.number().int().min(1).optional(),
}).strict();

export const revokeReportCardSchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

export const rejectBatchSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  expected_optimistic_version: z.number().int().min(1).optional(),
}).strict();

export const batchTransitionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  expected_optimistic_version: z.number().int().min(1).optional(),
}).strict();
