import { z } from "zod";

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const policyPatchSchema = z.object({
  student_max_active_loans: z.number().int().min(1).max(20),
  staff_max_active_loans: z.number().int().min(1).max(20),
  loan_period_days: z.number().int().min(1).max(365),
  renewal_period_days: z.number().int().min(1).max(365),
  max_renewals: z.number().int().min(0).max(20),
  fine_per_day_paise: z.number().int().min(0).max(100_000),
  grace_days: z.number().int().min(0).max(30),
  max_fine_paise: z.number().int().min(0).max(100_000_000).nullable(),
  history_retention_years: z.number().int().min(1).max(30),
}).partial().strict().refine((v) => Object.keys(v).length > 0, { message: "At least one policy setting is required" });

export const copyAddSchema = z.object({ accession_no: text(1, 60), barcode: text(1, 60).nullable().optional(), shelf_location: text(1, 80).nullable().optional() }).strict();
export const copyStatusSchema = z.object({ status: z.enum(["available", "lost", "damaged", "missing", "retired"]), reason: text(3, 400) }).strict();
export const stocktakeSchema = z.object({ observed_accessions: z.array(text(1, 60)).max(50_000) }).strict()
  .refine((v) => new Set(v.observed_accessions).size === v.observed_accessions.length, { message: "observed_accessions must be unique", path: ["observed_accessions"] });

export const purgeLoanSchema = z.object({ reason: text(5, 300) }).strict();
export const waiveFineSchema2 = z.object({ fine_waiver_reason: text(3, 400) });
export const disputeOpenSchema = z.object({ reason: text(3, 1000) }).strict();
export const disputeResolveSchema = z.object({ accept: z.boolean(), note: text(1, 500) }).strict();
export const collectionCompleteSchema = z.object({ fee_request_id: z.string().uuid(), claim_token: z.string().uuid() }).strict();
export const collectionSettleSchema = z.object({ fee_request_id: z.string().uuid() }).strict();

export const digitalLicenseSaveSchema = z.object({
  license_reference: text(1, 120), starts_on: dateYmd, ends_on: dateYmd.nullable().optional(),
  max_accesses_per_user_day: z.number().int().min(1).max(500).default(20),
  allowed_borrower_types: z.array(z.enum(["student", "staff"])).min(1).max(2).default(["student", "staff"]),
}).strict();

export const acquisitionRequestSchema = z.object({
  indent_id: z.string().uuid(),
  items: z.array(z.object({ book_id: z.string().uuid(), indent_line_id: z.string().uuid(), copies: z.number().int().min(1).max(10_000) }).strict()).min(1).max(100),
}).strict();
export const acquisitionReceiveSchema = z.object({
  goods_receipt_line_id: z.string().uuid(), copies: z.number().int().min(1).max(10_000), accession_numbers: z.array(text(1, 60)).max(10_000).optional(),
  /** A repeat of the same receipt (a retry) carries the same key and changes nothing; a different receipt on the same delivery line needs its own. */
  idempotency_key: text(1, 120).optional(),
}).strict().refine((v) => !v.accession_numbers || v.accession_numbers.length === v.copies, { message: "accession_numbers must match copies", path: ["accession_numbers"] });

export const adapterSetSchema = z.object({
  status: z.enum(["unavailable", "available"]), contract_version: z.string().regex(/^v[0-9]{1,2}$/).default("v1"),
  config: z.record(z.string(), z.unknown()).default({}), note: text(0, 300).nullable().optional(),
}).strict();
