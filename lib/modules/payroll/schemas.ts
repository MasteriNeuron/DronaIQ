import { z } from "zod";

export const PAYROLL_RUN_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "locked",
] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const createSalaryStructureSchema = z.object({
  staff_id: z.string().uuid(),
  effective_from: dateYmd,
  basic_paise: z.number().int().min(0),
  hra_paise: z.number().int().min(0).default(0),
  da_paise: z.number().int().min(0).default(0),
  special_allowance_paise: z.number().int().min(0).default(0),
  pf_applicable: z.boolean().default(true),
  esic_applicable: z.boolean().default(false),
  pt_state_code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Expected 2-letter Indian state code (e.g. UP, MH, KA, WB)")
    .default("UP"),
  tds_monthly_paise: z.number().int().min(0).default(0),
  pan_number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Invalid PAN format")
    .nullable()
    .optional(),
  pf_uan: z.string().trim().max(30).nullable().optional(),
  esic_number: z.string().trim().max(30).nullable().optional(),
  bank_account_last4: z
    .string()
    .trim()
    .regex(/^[0-9]{1,4}$/, "bank_account_last4 must be 1 to 4 digits")
    .nullable()
    .optional(),
  bank_ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC format")
    .nullable()
    .optional(),
});

export const generatePayrollRunSchema = z.object({
  academic_session_id: z.string().uuid(),
  pay_year: z.number().int().min(2000).max(2100),
  pay_month: z.number().int().min(1).max(12),
  working_days: z.number().min(1).max(31).optional(),
  lop_overrides: z.record(z.string().uuid(), z.number().min(0).max(31)).optional(),
});

export const patchPayrollSlipSchema = z.object({
  lop_days: z.number().min(0).max(31).optional(),
  manual_adjustment_paise: z.number().int().optional(),
  adjustment_note: z.string().trim().max(400).nullable().optional(),
});
