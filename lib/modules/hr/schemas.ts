import { z } from "zod";

export const createStatutoryPolicySchema = z.object({
  policy_code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  epf_wage_cap_paise: z.number().int().min(0).default(1_500_000),
  epf_employee_bps: z.number().int().min(0).max(10000).default(1200),
  epf_employer_bps: z.number().int().min(0).max(10000).default(1200),
  esic_gross_ceiling_paise: z.number().int().min(0).default(2_100_000),
  esic_employee_bps: z.number().int().min(0).max(10000).default(75),
  esic_employer_bps: z.number().int().min(0).max(10000).default(325),
  pt_slabs_json: z.record(z.string(), z.unknown()).default({}),
  gratuity_min_years: z.number().int().min(0).max(30).default(5),
  gratuity_max_paise: z.number().int().min(0).default(200_000_000),
}).strict();

export const createWorkShiftSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,32}$/),
  name: z.string().trim().min(2).max(100),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  break_minutes: z.number().int().min(0).max(180).default(30),
  min_full_day_minutes: z.number().int().min(60).max(960).default(420),
  overtime_threshold_minutes: z.number().int().min(60).max(1080).default(480),
}).strict();

export const upsertEmployeeRecordSchema = z.object({
  staff_id: z.string().uuid(),
  manager_staff_id: z.string().uuid().nullable().optional(),
  campus_code: z.string().trim().max(32).default(""),
  employment_type: z.enum(["permanent", "probation", "contract", "part_time", "visiting"]).default("permanent"),
  pay_grade: z.string().trim().max(40).nullable().optional(),
  confirmation_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  work_shift_id: z.string().uuid().nullable().optional(),
  pan_last4: z.string().trim().regex(/^[A-Z0-9]{4}$/).nullable().optional(),
  bank_ifsc: z.string().trim().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).nullable().optional(),
  bank_account_last4: z.string().trim().regex(/^[0-9]{4}$/).nullable().optional(),
  uan_ref: z.string().trim().max(24).nullable().optional(),
  esic_ref: z.string().trim().max(24).nullable().optional(),
}).strict();

export const createEmploymentEventSchema = z.object({
  staff_id: z.string().uuid(),
  event_type: z.enum(["joining", "confirmation", "transfer", "promotion", "salary_revision", "suspension", "resignation", "separation", "retirement"]),
  effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  details_json: z.record(z.string(), z.unknown()).default({}),
}).strict();

export const createLoanSchema = z.object({
  staff_id: z.string().uuid(),
  loan_type: z.enum(["loan", "advance"]),
  principal_paise: z.number().int().positive().max(500_000_000),
  total_installments: z.number().int().min(1).max(120),
  reason: z.string().trim().min(3).max(500),
  idempotency_key: z.string().trim().min(4).max(160),
}).strict();

export const decideSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decision_reason: z.string().trim().min(3).max(500),
}).strict();

export const loanRecoverySchema = z.object({
  amount_paise: z.number().int().positive().max(500_000_000),
  idempotency_key: z.string().trim().min(4).max(160),
  payroll_run_id: z.string().uuid().optional(),
}).strict();

const privateVaultKey = z.string().trim().min(3).max(300).refine(
  (k) => !/^(https?:\/\/|data:|\/)/i.test(k) && !k.includes(".."),
  { message: "must be a private relative vault key" },
);

export const createReimbursementSchema = z.object({
  staff_id: z.string().uuid(),
  category: z.enum(["travel", "medical", "books", "training", "food", "communication", "other"]),
  amount_paise: z.number().int().positive().max(100_000_000),
  description: z.string().trim().min(3).max(500),
  receipt_vault_key: privateVaultKey.optional(),
  idempotency_key: z.string().trim().min(4).max(160),
}).strict();

export const createPayrollAdjustmentSchema = z.object({
  staff_id: z.string().uuid(),
  pay_year: z.number().int().min(2000).max(2100),
  pay_month: z.number().int().min(1).max(12),
  adjustment_type: z.enum(["bonus", "incentive", "overtime", "arrear", "revision_diff", "deduction"]),
  amount_paise: z.number().int().positive().max(500_000_000),
  reason: z.string().trim().min(3).max(500),
}).strict();

export const encashLeaveSchema = z.object({
  staff_id: z.string().uuid(),
  academic_session_id: z.string().uuid(),
  leave_type: z.string().trim().min(1).max(40),
  days: z.number().positive().max(365),
}).strict();

export const createFnfSettlementSchema = z.object({
  staff_id: z.string().uuid(),
  separation_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  unpaid_salary_paise: z.number().int().min(0).default(0),
  leave_encashment_paise: z.number().int().min(0).default(0),
  gratuity_paise: z.number().int().min(0).default(0),
  bonus_arrears_paise: z.number().int().min(0).default(0),
  loan_recovery_paise: z.number().int().min(0).default(0),
  notice_recovery_paise: z.number().int().min(0).default(0),
  notes: z.string().trim().max(500).optional(),
}).strict();

export const createEmployeeDocumentSchema = z.object({
  staff_id: z.string().uuid(),
  doc_type: z.enum(["offer_letter", "contract", "appointment", "relieving", "id_proof_meta", "qualification", "tax_declaration", "other"]),
  label: z.string().trim().min(2).max(140),
  storage_key: privateVaultKey,
}).strict();
