import { z } from "zod";

export const FEE_HEAD_CATEGORIES = [
  "tuition", "admission", "registration", "exam", "lab", "library", "sports", "development", "activity", "transport_ref", "hostel_ref", "custom",
] as const;

export const PAYMENT_METHODS = ["upi_qr", "upi_autopay", "cash", "cheque", "bank_transfer", "other"] as const;

export const createFeeHeadSchema = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().trim().min(2).max(120),
  category: z.enum(FEE_HEAD_CATEGORIES).default("tuition"),
  is_tax_exempt: z.boolean().default(true),
  is_refundable: z.boolean().default(false),
}).strict();

export const createInstallmentSchema = z.object({
  fee_structure_id: z.string().uuid(),
  installments: z.array(z.object({
    installment_no: z.number().int().min(1).max(36),
    label: z.string().trim().min(1).max(80),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amount_paise: z.number().int().positive().max(1_000_000_000),
    campus_code: z.string().trim().max(32).default(""),
  }).strict()).min(1).max(36),
}).strict();

export const createFeeAssignmentSchema = z.object({
  fee_structure_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
  scope: z.enum(["class", "campus", "student"]),
  campus_code: z.string().trim().max(32).default(""),
  class_id: z.string().uuid().optional(),
  student_id: z.string().uuid().optional(),
}).strict().refine(
  (v) =>
    (v.scope === "student" && Boolean(v.student_id)) ||
    (v.scope === "class" && Boolean(v.class_id) && !v.student_id) ||
    (v.scope === "campus" && !v.student_id),
  { message: "Assignment scope must match class_id / student_id fields" },
);

export const generateDemandsSchema = z.object({
  fee_structure_id: z.string().uuid(),
  student_ids: z.array(z.string().uuid()).min(1).max(500),
  period_label: z.string().trim().min(1).max(80),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  academic_session_id: z.string().uuid().optional(),
  class_id: z.string().uuid().optional(),
  campus_code: z.string().trim().max(32).default(""),
  installment_id: z.string().uuid().optional(),
}).strict();

export const recordPaymentSchema = z.object({
  student_id: z.string().uuid(),
  amount_paise: z.number().int().positive().max(1_000_000_000),
  method: z.enum(PAYMENT_METHODS),
  idempotency_key: z.string().trim().min(8).max(160).regex(/^[A-Za-z0-9_.:-]+$/),
  provider: z.string().trim().max(40).optional(),
  provider_txn_id: z.string().trim().max(120).optional(),
  reference_no: z.string().trim().max(100).optional(),
  bank_name: z.string().trim().max(100).optional(),
  instrument_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  target_invoice_id: z.string().uuid().optional(),
}).strict();

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

export const createConcessionPolicySchema = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().trim().min(2).max(120),
  concession_type: z.enum(["scholarship", "merit", "sibling", "staff_ward", "financial_aid", "discount", "custom"]),
  calc_mode: z.enum(["bps", "fixed_paise"]),
  value: z.number().int().positive().max(1_000_000_000),
  max_cap_paise: z.number().int().positive().max(1_000_000_000).nullable().optional(),
  requires_maker_checker: z.boolean().default(true),
}).strict().refine((v) => v.calc_mode !== "bps" || v.value <= 10000, {
  message: "Basis points value cannot exceed 10000 (100%)",
});

export const createWaiverRequestSchema = z.object({
  student_id: z.string().uuid(),
  invoice_id: z.string().uuid(),
  concession_policy_id: z.string().uuid().optional(),
  waiver_type: z.enum(["scholarship", "discount", "sibling", "financial_aid", "staff_ward", "late_fee_waiver", "authorized_waiver"]),
  amount_paise: z.number().int().positive().max(1_000_000_000),
  reason: z.string().trim().min(5).max(500),
  idempotency_key: z.string().trim().min(4).max(160),
}).strict();

export const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decision_reason: z.string().trim().min(3).max(500),
}).strict();

export const createAdjustmentSchema = z.object({
  student_id: z.string().uuid(),
  invoice_id: z.string().uuid(),
  adjustment_type: z.enum(["credit", "debit", "late_fee_waiver", "dispute_hold", "write_off"]),
  amount_paise: z.number().int().min(0).max(1_000_000_000),
  reason: z.string().trim().min(5).max(500),
  idempotency_key: z.string().trim().min(4).max(160),
}).strict().refine((v) => v.adjustment_type === "dispute_hold" || v.amount_paise > 0, {
  message: "amount_paise must be positive for monetary adjustments",
});

export const reconcileSettlementSchema = z.object({
  provider: z.string().trim().min(2).max(40),
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lines: z.array(z.object({
    external_txn_id: z.string().trim().min(1).max(120),
    amount_paise: z.number().int().positive().max(1_000_000_000),
  }).strict()).min(1).max(2000),
}).strict();

export const feeStructureInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  academic_year: z.string().trim().regex(/^\d{4}-\d{2,4}$/),
  class_label: z.string().trim().max(40).optional(),
  academic_session_id: z.string().uuid().optional(),
  class_id: z.string().uuid().optional(),
  campus_code: z.string().trim().max(32).default(""),
  components: z.array(z.object({
    head_code: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(100),
    amount_paise: z.number().int().positive().max(1_000_000_000),
  }).strict()).min(1).max(30),
  late_fee_rule: z.discriminatedUnion("type", [
    z.object({ type: z.literal("none") }).strict(),
    z.object({ type: z.literal("flat"), amount_paise: z.number().int().positive(), grace_days: z.number().int().min(0).max(90).default(0) }).strict(),
    z.object({
      type: z.literal("per_day"),
      amount_paise: z.number().int().positive(),
      grace_days: z.number().int().min(0).max(90).default(0),
      cap_paise: z.number().int().positive().optional(),
    }).strict(),
  ]).default({ type: "none" }),
  sibling_discount_rule: z.object({
    second_child_bps: z.number().int().min(0).max(10000).optional(),
    third_plus_bps: z.number().int().min(0).max(10000).optional(),
  }).strict().default({}),
  reminder_offsets: z.array(z.number().int().min(-30).max(180)).min(1).max(8).default([-3, 1, 7, 15]),
}).strict();
