import { createHash, timingSafeEqual } from "node:crypto";

export interface LateFeeRule {
  type: "none" | "flat" | "per_day";
  amount_paise?: number;
  grace_days?: number;
  cap_paise?: number;
}

export interface ConcessionRule {
  calc_mode: "bps" | "fixed_paise";
  value: number;
  max_cap_paise?: number | null;
}

/** Ensures installment schedule amounts reconcile cleanly to the parent fee structure total. */
export function validateInstallmentSchedule(
  totalPaise: number,
  installments: ReadonlyArray<{ installment_no: number; amount_paise: number; due_date: string }>,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (installments.length === 0) return { valid: false, errors: ["At least one installment is required"] };
  const nums = new Set<number>();
  let sum = 0;
  for (const inst of installments) {
    if (nums.has(inst.installment_no)) errors.push(`Duplicate installment_no ${inst.installment_no}`);
    nums.add(inst.installment_no);
    if (inst.amount_paise <= 0) errors.push(`Installment ${inst.installment_no} amount must be positive`);
    sum += inst.amount_paise;
  }
  if (sum !== totalPaise) {
    errors.push(`Installment total (${sum}) must equal fee structure total (${totalPaise})`);
  }
  return { valid: errors.length === 0, errors };
}

/** Deterministic concession calculation in integer paise (never floats). */
export function computeConcessionPaise(grossPaise: number, rule: ConcessionRule): number {
  if (grossPaise <= 0 || rule.value <= 0) return 0;
  const raw =
    rule.calc_mode === "bps"
      ? Math.floor((grossPaise * Math.min(rule.value, 10000)) / 10000)
      : rule.value;
  const capped = rule.max_cap_paise != null ? Math.min(raw, rule.max_cap_paise) : raw;
  return Math.min(capped, grossPaise);
}

/** Deterministic sibling concession calculation based on birth/admission rank (1 = eldest). */
export function computeSiblingDiscountPaise(
  grossPaise: number,
  rank: number,
  rule: { second_child_bps?: number; third_plus_bps?: number },
): number {
  if (grossPaise <= 0 || rank < 2) return 0;
  const bps = rank === 2 ? (rule.second_child_bps ?? 0) : (rule.third_plus_bps ?? 0);
  if (bps <= 0) return 0;
  return Math.floor((grossPaise * Math.min(bps, 10000)) / 10000);
}

/** Deterministic late-fee calculation matching `public.fee_assess_late_fees`. */
export function computeLateFeePaise(dueDateIso: string, asOfIso: string, rule: LateFeeRule): number {
  if (rule.type === "none" || !rule.amount_paise || rule.amount_paise <= 0) return 0;
  const due = Date.parse(`${dueDateIso.slice(0, 10)}T00:00:00Z`);
  const asOf = Date.parse(`${asOfIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(due) || !Number.isFinite(asOf)) return 0;
  const daysPastDue = Math.floor((asOf - due) / 86_400_000);
  const grace = rule.grace_days ?? 0;
  const chargeableDays = daysPastDue - grace;
  if (chargeableDays <= 0) return 0;
  if (rule.type === "flat") return rule.amount_paise;
  const accrued = rule.amount_paise * chargeableDays;
  return rule.cap_paise != null ? Math.min(accrued, rule.cap_paise) : accrued;
}

/** Pure FIFO allocation preview (oldest due date first, optional target invoice prioritized). */
export function planFifoAllocation(
  amountPaise: number,
  invoices: ReadonlyArray<{ id: string; due_date: string; balance_paise: number }>,
  targetInvoiceId?: string,
): { allocations: Array<{ invoice_id: string; amount_paise: number }>; allocated_paise: number; unallocated_paise: number } {
  const ordered = [...invoices]
    .filter((i) => i.balance_paise > 0)
    .sort((a, b) => {
      const ta = targetInvoiceId && a.id === targetInvoiceId ? 0 : 1;
      const tb = targetInvoiceId && b.id === targetInvoiceId ? 0 : 1;
      return ta - tb || a.due_date.localeCompare(b.due_date) || a.id.localeCompare(b.id);
    });
  let left = Math.max(0, amountPaise);
  const allocations: Array<{ invoice_id: string; amount_paise: number }> = [];
  let allocated = 0;
  for (const inv of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, inv.balance_paise);
    allocations.push({ invoice_id: inv.id, amount_paise: take });
    left -= take;
    allocated += take;
  }
  return { allocations, allocated_paise: allocated, unallocated_paise: left };
}

/** Computes aging buckets matching MIS (`0-30`, `31-60`, `61-90`, `90+`). */
export function computeAgingBuckets(
  invoices: ReadonlyArray<{ due_date: string; balance_paise: number; status: string }>,
  asOfIso: string,
): Record<"current" | "0-30" | "31-60" | "61-90" | "90+", { count: number; amount_paise: number }> {
  const out = {
    current: { count: 0, amount_paise: 0 },
    "0-30": { count: 0, amount_paise: 0 },
    "31-60": { count: 0, amount_paise: 0 },
    "61-90": { count: 0, amount_paise: 0 },
    "90+": { count: 0, amount_paise: 0 },
  };
  const asOf = Date.parse(`${asOfIso.slice(0, 10)}T00:00:00Z`);
  for (const inv of invoices) {
    if (!["open", "partial"].includes(inv.status) || inv.balance_paise <= 0) continue;
    const due = Date.parse(`${inv.due_date.slice(0, 10)}T00:00:00Z`);
    const days = Math.floor((asOf - due) / 86_400_000);
    const key = days < 0 ? "current" : days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
    out[key].count += 1;
    out[key].amount_paise += inv.balance_paise;
  }
  return out;
}

/** Rejects accidental card credential fields (PCI safety). */
const FORBIDDEN_CARD_KEYS = new Set(["card_number", "cardnumber", "pan", "cvv", "cvc", "expiry", "exp_month", "exp_year", "pin"]);
export function assertNoCardCredentials(payload: unknown): void {
  if (!payload || typeof payload !== "object") return;
  if (Array.isArray(payload)) {
    for (const item of payload) assertNoCardCredentials(item);
    return;
  }
  for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
    if (FORBIDDEN_CARD_KEYS.has(k.toLowerCase())) {
      throw new Error(`Forbidden payment credential field: ${k}`);
    }
    assertNoCardCredentials(v);
  }
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function verifyReceiptHashConstantTime(expectedHex: string, actualHex: string | null | undefined): boolean {
  if (!actualHex || !/^[0-9a-f]{64}$/i.test(expectedHex) || !/^[0-9a-f]{64}$/i.test(actualHex)) return false;
  const a = Buffer.from(expectedHex.toLowerCase(), "hex");
  const b = Buffer.from(actualHex.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
