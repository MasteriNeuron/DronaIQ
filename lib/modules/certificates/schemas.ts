import { z } from "zod";

export const CERTIFICATE_TYPES = [
  "tc",
  "bonafide",
  "character",
  "study",
  "achievement",
  "migration",
] as const;

export type CertificateType = (typeof CERTIFICATE_TYPES)[number];

export const CERTIFICATE_PREFIXES: Record<CertificateType, string> = {
  tc: "TC",
  bonafide: "BON",
  character: "CHR",
  study: "STD",
  achievement: "ACH",
  migration: "MIG",
};

export const recipientSnapshotSchema = z.object({
  full_name: z.string().trim().min(1).max(200),
  father_name: z.string().trim().max(200).optional(),
  mother_name: z.string().trim().max(200).optional(),
  admission_no: z.string().trim().min(1).max(60),
  class_label: z.string().trim().min(1).max(60),
  academic_year: z.string().trim().min(4).max(20),
  conduct: z.string().trim().max(100).optional(),
  reason_for_leaving: z.string().trim().max(300).optional(),
});

export type RecipientSnapshot = z.infer<typeof recipientSnapshotSchema>;

export const clearancesSchema = z.object({
  fee_cleared: z.boolean().optional(),
  library_cleared: z.boolean().optional(),
  override_reason: z.string().trim().min(3).max(300).optional(),
});

export type CertificateClearances = z.infer<typeof clearancesSchema>;

export const createCertificateSchema = z.object({
  template_id: z.string().uuid().optional(),
  certificate_type: z.enum(CERTIFICATE_TYPES),
  academic_year_label: z.string().trim().min(4).max(20),
  student_ref_id: z.string().uuid().optional(),
  recipient_snapshot_json: recipientSnapshotSchema,
  clearances_json: clearancesSchema.default({}),
  status: z.enum(["draft", "pending_approval"]).default("pending_approval"),
  issue_immediately: z.boolean().optional(),
});

export const rejectCertificateSchema = z.object({
  rejection_reason: z.string().trim().min(3).max(500),
});

export const revokeCertificateSchema = z.object({
  revoked_reason: z.string().trim().min(3).max(500),
});

export const batchCertificatesSchema = z.object({
  certificate_type: z.enum(["bonafide", "study", "achievement"]),
  academic_year_label: z.string().trim().min(4).max(20),
  template_id: z.string().uuid().optional(),
  items: z
    .array(
      z.object({
        student_ref_id: z.string().uuid().optional(),
        recipient_snapshot_json: recipientSnapshotSchema,
      }),
    )
    .min(1)
    .max(100),
});

export const verificationCodeSchema = z
  .string()
  .trim()
  .regex(/^DQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/, "Invalid verification code format");

export const createTemplateSchema = z.object({
  certificate_type: z.enum(CERTIFICATE_TYPES),
  name: z.string().trim().min(1).max(120),
  locale: z.enum(["en", "hi"]).default("en"),
  body_template: z.string().trim().min(10).max(20_000),
  requires_principal_approval: z.boolean().default(true),
  is_default: z.boolean().default(false),
}).strict();

// ---------------------------------------------------------------------------
// Module 25 v2 lifecycle schemas
// ---------------------------------------------------------------------------

export const TYPE_CODE_RE = /^[a-z][a-z0-9_]{1,48}$/;

export const PUBLIC_DISCLOSURE_BASIS_CODES = [
  "statute_mandate",
  "court_or_authority_order",
  "explicit_guardian_consent",
  "explicit_adult_student_consent",
  "institutional_public_honour",
] as const;

export const upsertCertificateTypeSchema = z.object({
  code: z.string().trim().regex(TYPE_CODE_RE),
  label: z.string().trim().min(2).max(120),
  category: z.enum(["student", "financial", "achievement", "staff", "institutional"]),
  campus_code: z.string().trim().max(32).default(""),
  board_code: z.string().trim().max(32).optional(),
  prefix: z.string().trim().regex(/^[A-Z0-9]{2,12}$/),
  requires_no_dues: z.boolean().default(false),
  required_clearances: z.array(z.enum(["fees", "library", "transport", "hostel", "other"])).default([]),
  requires_principal_approval: z.boolean().default(true),
  requires_maker_checker: z.boolean().default(true),
  allow_self_request: z.boolean().default(false),
  allow_duplicate: z.boolean().default(true),
  serial_policy_mode: z.enum(["sequential_gapless", "sequential_standard"]).default("sequential_standard"),
  default_expiry_days: z.number().int().min(1).max(36500).nullable().optional(),
  retention_days: z.number().int().min(30).max(36500).default(3650),
  required_fields: z.array(z.string().trim().min(1).max(64)).min(1).default(["full_name"]),
  policy_pack_version: z.string().trim().min(1).max(32).default("v1"),
  public_disclosure_mode: z.enum(["minimal", "named_with_basis"]).default("minimal"),
  public_disclosure_fields: z.array(z.enum(["recipient_name", "class_label"])).default([]),
  public_disclosure_basis_code: z.enum(PUBLIC_DISCLOSURE_BASIS_CODES).optional(),
  public_disclosure_policy_ref: z.string().trim().min(5).max(120).optional(),
  public_disclosure_basis: z.string().trim().min(5).max(300).optional(),
  is_active: z.boolean().default(true),
}).strict().superRefine((val, ctx) => {
  if (val.public_disclosure_mode === "named_with_basis") {
    if (!val.public_disclosure_basis_code) {
      ctx.addIssue({
        code: "custom",
        path: ["public_disclosure_basis_code"],
        message: "An enumerated public_disclosure_basis_code is required when public_disclosure_mode is named_with_basis",
      });
    }
    if (!val.public_disclosure_policy_ref || val.public_disclosure_policy_ref.trim().length < 5) {
      ctx.addIssue({
        code: "custom",
        path: ["public_disclosure_policy_ref"],
        message: "public_disclosure_policy_ref is required when public_disclosure_mode is named_with_basis",
      });
    }
    if (!val.public_disclosure_basis || val.public_disclosure_basis.trim().length < 5) {
      ctx.addIssue({
        code: "custom",
        path: ["public_disclosure_basis"],
        message: "public_disclosure_basis summary is required when public_disclosure_mode is named_with_basis",
      });
    }
    if (val.public_disclosure_fields.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["public_disclosure_fields"],
        message: "Select at least one allow-listed field when enabling named_with_basis",
      });
    }
  }
});

export const createTemplateVersionSchema = z.object({
  template_id: z.string().uuid().optional(),
  type_code: z.string().trim().regex(TYPE_CODE_RE),
  campus_code: z.string().trim().max(32).default(""),
  board_code: z.string().trim().max(32).optional(),
  academic_session_id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  locale: z.enum(["en", "hi", "bilingual"]).default("en"),
  body_template: z.string().trim().min(10).max(30_000),
  field_schema: z.array(z.object({
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(120),
    source: z.enum(["sis", "guardian", "academics", "attendance", "fees", "library", "transport", "certificates", "manual"]),
    required: z.boolean().default(false),
    format: z.enum(["text", "date", "date_words", "number", "number_words", "currency_inr"]).default("text"),
  })).default([]),
  date_format: z.string().trim().min(4).max(32).default("DD-MM-YYYY"),
  number_format: z.string().trim().min(2).max(16).default("en-IN"),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

export const upsertSerialPolicySchema = z.object({
  scope_type: z.enum(["tenant", "campus", "certificate_type", "session"]).default("certificate_type"),
  campus_code: z.string().trim().max(32).default(""),
  type_code: z.string().trim().regex(TYPE_CODE_RE),
  academic_year_label: z.string().trim().min(4).max(20),
  prefix: z.string().trim().regex(/^[A-Z0-9]{2,12}$/),
  suffix: z.string().trim().max(12).default(""),
  separator: z.enum(["/", "-", "_"]).default("/"),
  pad_width: z.number().int().min(2).max(10).default(4),
  reset_policy: z.enum(["yearly", "session", "continuous"]).default("session"),
  policy_mode: z.enum(["sequential_gapless", "sequential_standard"]).default("sequential_standard"),
  is_active: z.boolean().default(true),
}).strict();

export const createCertificateRequestSchema = z.object({
  idempotency_key: z.string().trim().min(4).max(128),
  type_code: z.string().trim().regex(TYPE_CODE_RE),
  campus_code: z.string().trim().max(32).default(""),
  academic_session_id: z.string().uuid().optional(),
  academic_year_label: z.string().trim().min(4).max(20),
  subject_type: z.enum(["student", "staff", "institutional"]).default("student"),
  student_id: z.string().uuid().optional(),
  staff_id: z.string().uuid().optional(),
  template_version_id: z.string().uuid().optional(),
  reason: z.string().trim().max(1000).optional(),
  submit_immediately: z.boolean().default(false),
  is_duplicate_request: z.boolean().default(false),
  is_reissue_request: z.boolean().default(false),
  original_certificate_id: z.string().uuid().optional(),
  manual_fields: z.record(z.string().max(64), z.string().max(500)).default({}),
  supporting_documents: z.array(z.object({
    artifact_id: z.string().uuid(),
    label: z.string().trim().min(1).max(120),
  })).max(20).default([]),
  correlation_id: z.string().trim().max(128).optional(),
}).strict();

export const transitionRequestSchema = z.object({
  to_status: z.enum([
    "submitted", "under_review", "awaiting_clearance", "changes_requested",
    "on_hold", "approved", "generated", "signed", "issued", "rejected", "cancelled", "expired",
  ]),
  reason: z.string().trim().max(500).optional(),
  expected_version: z.number().int().min(1).optional(),
  override_reason: z.string().trim().min(3).max(500).optional(),
}).strict();

export const clearanceDecisionSchema = z.object({
  department: z.enum(["fees", "library", "transport", "hostel", "other"]),
  department_label: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["pending", "cleared", "disputed", "waived", "not_applicable"]),
  reason: z.string().trim().max(500).optional(),
  supporting_reference: z.string().trim().max(120).optional(),
  waiver_reason: z.string().trim().min(3).max(500).optional(),
}).strict();

export const cancellationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request"),
    reason: z.string().trim().min(3).max(500),
    supporting_evidence: z.array(z.object({
      artifact_id: z.string().uuid().optional(),
      note: z.string().trim().max(300),
    })).max(10).default([]),
  }).strict(),
  z.object({
    action: z.literal("review"),
    cancellation_id: z.string().uuid(),
    decision: z.enum(["under_review", "rejected"]),
    reason: z.string().trim().max(500).optional(),
  }).strict(),
  z.object({
    action: z.literal("approve"),
    cancellation_id: z.string().uuid(),
    replacement_certificate_id: z.string().uuid().optional(),
    reason: z.string().trim().max(500).optional(),
  }).strict(),
]);

export const verificationTokenV2Schema = z
  .string()
  .trim()
  .regex(/^(DQT_[A-Za-z0-9_-]{32,64}|DQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})$/, "Invalid verification token format");
