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
