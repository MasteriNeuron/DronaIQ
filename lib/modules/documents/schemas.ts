import { z } from "zod";

export const DOC_CATEGORIES = ["identity", "academic", "medical", "transfer", "fee", "certificate", "hr", "procurement", "asset", "library", "legal", "general"] as const;
export const DOC_SUBJECT_KINDS = ["school", "student", "staff", "vendor", "asset", "procurement"] as const;
export const DOC_VISIBILITIES = ["private", "office", "subject", "guardian"] as const;
export const DOC_ENTITY_TYPES = ["indent", "purchase_order", "goods_receipt", "invoice", "vendor", "asset", "payment", "other"] as const;
export const DOC_STATUSES = ["active", "archived", "deleted"] as const;
/** Only these file types are accepted into the vault, and each is checked against the file's first bytes when the upload is confirmed. */
export const DOC_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const DOC_MAX_BYTES = 15 * 1024 * 1024;

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

export const createDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(DOC_CATEGORIES).exclude(["certificate"]),
  subject_kind: z.enum(DOC_SUBJECT_KINDS).default("school"),
  subject_id: uuid.nullish(),
  visibility: z.enum(DOC_VISIBILITIES).default("private"),
  campus_code: z.string().trim().max(32).default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  metadata: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).default({}),
  expires_on: day.nullish(),
  entity_type: z.enum(DOC_ENTITY_TYPES).nullish(),
  entity_id: uuid.nullish(),
  idempotency_key: z.string().min(4).max(128).optional(),
}).superRefine((v, ctx) => {
  if ((v.subject_kind === "student" || v.subject_kind === "staff") && !v.subject_id) ctx.addIssue({ code: "custom", path: ["subject_id"], message: "choose the student or staff member" });
  if (v.visibility === "guardian" && v.subject_kind !== "student") ctx.addIssue({ code: "custom", path: ["visibility"], message: "family visibility needs a student" });
  if (v.visibility === "subject" && v.subject_kind !== "student" && v.subject_kind !== "staff") ctx.addIssue({ code: "custom", path: ["visibility"], message: "subject visibility needs a student or staff member" });
  if (!!v.entity_type !== !!v.entity_id) ctx.addIssue({ code: "custom", path: ["entity_id"], message: "give both the linked record type and id" });
});

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  visibility: z.enum(DOC_VISIBILITIES).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  metadata: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional(),
  expires_on: day.nullable().optional(),
}).refine((v) => Object.keys(v).length > 0, "nothing to change");

export const beginUploadSchema = z.object({
  mime_type: z.enum(DOC_MIME_TYPES),
  size_bytes: z.number().int().positive().max(DOC_MAX_BYTES),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/, "SHA-256 as 64 hex characters"),
  filename: z.string().trim().min(1).max(200).optional(),
  new_expires_on: day.nullish(),
});
export const confirmUploadSchema = z.object({ version_id: uuid });

export const statusChangeSchema = z.object({ to: z.enum(DOC_STATUSES), reason: z.string().trim().max(300).optional() });
export const shareSchema = z.object({ grantee_user_id: uuid, can_download: z.boolean().default(true), ttl_days: z.number().int().min(1).max(365).default(14), note: z.string().trim().max(300).nullish() });
export const attachmentIssueSchema = z.object({
  recipient_user_id: uuid, ttl_hours: z.number().int().min(1).max(336).default(168), max_uses: z.number().int().min(1).max(20).default(3),
  grant_access: z.boolean().default(false), source: z.string().trim().max(120).nullish(),
});
export const requirementSchema = z.object({ subject_kind: z.enum(["student", "staff"]), category: z.enum(DOC_CATEGORIES).exclude(["procurement", "asset"]), label: z.string().trim().min(1).max(120), required: z.boolean().default(true) });
export const bulkRequestSchema = z.object({
  type_code: z.string().trim().min(1).max(40), academic_year_label: z.string().trim().min(4).max(20), reason: z.string().trim().max(500).optional(), campus_code: z.string().trim().max(32).default(""),
  student_ids: z.array(uuid).min(1).max(200), idempotency_prefix: z.string().trim().min(4).max(80),
});
export const bulkIssueSchema = z.object({ request_ids: z.array(uuid).min(1).max(100), require_signature: z.boolean().default(false) });

/** The reference another module stores for a document. Opaque to them; resolved here. */
export const DOC_REF_RE = /^m25:doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const docRef = (id: string) => `m25:doc:${id}`;

export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type BeginUploadInput = z.infer<typeof beginUploadSchema>;
