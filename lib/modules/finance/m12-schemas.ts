import { z } from "zod";

export const createCostCentreSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/),
  name: z.string().trim().min(2).max(120),
  campus_code: z.string().trim().max(32).default(""),
  parent_id: z.string().uuid().optional(),
}).strict();

export const createTaxCodeSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/),
  name: z.string().trim().min(2).max(120),
  tax_type: z.enum(["gst", "cgst", "sgst", "igst", "tds", "cess", "exempt"]),
  rate_bps: z.number().int().min(0).max(10000),
  ledger_account_id: z.string().uuid(),
}).strict();

export const createVoucherSchema = z.object({
  voucher_type: z.enum(["income", "expense", "payment", "receipt", "contra"]),
  voucher_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campus_code: z.string().trim().max(32).default(""),
  cost_centre_id: z.string().uuid().optional(),
  party_name: z.string().trim().max(120).optional(),
  debit_account_id: z.string().uuid(),
  credit_account_id: z.string().uuid(),
  base_amount_paise: z.number().int().positive().max(10_000_000_000),
  tax_code_id: z.string().uuid().optional(),
  tds_code_id: z.string().uuid().optional(),
  narration: z.string().trim().min(3).max(500),
  idempotency_key: z.string().trim().min(4).max(160),
}).strict().refine((v) => v.debit_account_id !== v.credit_account_id, {
  message: "debit_account_id and credit_account_id must be distinct",
});

export const decideSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decision_reason: z.string().trim().min(3).max(500),
}).strict();

export const createPeriodReopenSchema = z.object({
  period_id: z.string().uuid(),
  reason: z.string().trim().min(10).max(500),
}).strict();

export const recurringLineSchema = z.object({
  account_id: z.string().uuid(),
  debit_paise: z.number().int().min(0).default(0),
  credit_paise: z.number().int().min(0).default(0),
  line_memo: z.string().trim().max(200).optional(),
}).strict().refine((l) => (l.debit_paise > 0 && l.credit_paise === 0) || (l.credit_paise > 0 && l.debit_paise === 0), {
  message: "Each line must have exactly one positive side (debit or credit)",
});

export const createRecurringJournalSchema = z.object({
  name: z.string().trim().min(2).max(120),
  frequency: z.enum(["monthly", "quarterly", "annual"]),
  next_run_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campus_code: z.string().trim().max(32).default(""),
  narration: z.string().trim().min(3).max(500),
  lines_json: z.array(recurringLineSchema).min(2).max(40),
}).strict();

export const runRecurringSchema = z.object({
  as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();
