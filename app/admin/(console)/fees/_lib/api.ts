export type FeeHeadCategory =
  | "tuition"
  | "admission"
  | "registration"
  | "exam"
  | "lab"
  | "library"
  | "sports"
  | "development"
  | "activity"
  | "transport_ref"
  | "hostel_ref"
  | "custom";

export type PaymentMethod =
  | "upi_qr"
  | "upi_autopay"
  | "cash"
  | "cheque"
  | "bank_transfer"
  | "other";

export interface FeeHead {
  id: string;
  code: string;
  name: string;
  category: FeeHeadCategory;
  is_tax_exempt: boolean;
  is_refundable: boolean;
}

export interface FeeStructureComponent {
  head_code: string;
  label: string;
  amount_paise: number;
}

export interface FeeStructure {
  id: string;
  name: string;
  academic_year: string;
  class_label: string | null;
  academic_session_id: string | null;
  class_id: string | null;
  campus_code: string;
  components: FeeStructureComponent[];
  total_paise: number;
  late_fee_rule:
    | { type: "none" }
    | { type: "flat"; amount_paise: number; grace_days: number }
    | { type: "per_day"; amount_paise: number; grace_days: number; cap_paise?: number };
  sibling_discount_rule: { second_child_bps?: number; third_plus_bps?: number };
  reminder_offsets: number[];
}

export interface ConcessionPolicy {
  id: string;
  code: string;
  name: string;
  concession_type:
    | "scholarship"
    | "merit"
    | "sibling"
    | "staff_ward"
    | "financial_aid"
    | "discount"
    | "custom";
  calc_mode: "bps" | "fixed_paise";
  value: number;
  max_cap_paise: number | null;
  requires_maker_checker: boolean;
}

export interface ReconciliationRun {
  id: string;
  provider: string;
  period_start: string;
  period_end: string;
  matched_count?: number;
  unmatched_count?: number;
  total_amount_paise?: number;
  status: string;
  created_at: string;
}

export interface StudentInvoiceRecord {
  id: string;
  student_id: string;
  invoice_no: string;
  period_label: string;
  due_date: string;
  total_paise: number;
  paid_paise: number;
  balance_paise: number;
  status: string;
}

export interface FeePaymentRecord {
  id: string;
  student_id: string;
  amount_paise: number;
  method: PaymentMethod | string;
  status: string;
  provider?: string | null;
  provider_txn_id?: string | null;
  reference_no?: string | null;
  received_at: string;
}

export interface FeeReceiptRecord {
  id: string;
  student_id: string;
  receipt_no: string;
  amount_paise: number;
  issued_at: string;
  status?: string;
}

export interface StudentStatementResponse {
  student_id: string;
  as_of: string;
  invoices: StudentInvoiceRecord[];
  payments: FeePaymentRecord[];
  receipts: FeeReceiptRecord[];
  ledger_entries: Array<Record<string, unknown>>;
  aging: {
    current_paise?: number;
    d1_30_paise?: number;
    d31_60_paise?: number;
    d61_90_paise?: number;
    d90_plus_paise?: number;
    total_overdue_paise?: number;
  };
}

export interface GatewayOrderRecord {
  id: string;
  student_id?: string;
  amount_paise: number;
  status: string;
  provider?: string;
  provider_order_id?: string;
  created_at: string;
}

export interface GatewayRefundRecord {
  id: string;
  order_id?: string;
  payment_id?: string;
  amount_paise: number;
  status: string;
  reason?: string;
  created_at: string;
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const safe = typeof paise === "number" && !Number.isNaN(paise) ? paise : 0;
  const rupees = safe / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function parseRupeesToPaise(input: string | number): number | null {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function computeInstallmentSumCheck(
  totalPaise: number,
  installments: ReadonlyArray<{ amount_paise: number; due_date: string }>,
): { valid: boolean; sumPaise: number; diffPaise: number; error?: string } {
  if (installments.length === 0) {
    return {
      valid: false,
      sumPaise: 0,
      diffPaise: totalPaise,
      error: "Add at least one installment.",
    };
  }
  let sumPaise = 0;
  for (const inst of installments) {
    if (inst.amount_paise <= 0) {
      return {
        valid: false,
        sumPaise,
        diffPaise: totalPaise - sumPaise,
        error: "Each installment amount must be greater than zero.",
      };
    }
    sumPaise += inst.amount_paise;
  }
  const diffPaise = totalPaise - sumPaise;
  if (diffPaise !== 0) {
    return {
      valid: false,
      sumPaise,
      diffPaise,
      error: `Installments sum (${formatInrFromPaise(sumPaise)}) must match structure total (${formatInrFromPaise(totalPaise)}).`,
    };
  }
  return { valid: true, sumPaise, diffPaise: 0 };
}

export function computeCollectionSummary(
  invoices: ReadonlyArray<{
    total_paise: number;
    paid_paise: number;
    balance_paise: number;
    due_date: string;
    status: string;
  }>,
  asOfIso: string,
): {
  billedPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
  overduePaise: number;
  collectionPct: number | null;
  buckets: Array<{ label: string; paise: number; count: number }>;
} {
  let billedPaise = 0;
  let collectedPaise = 0;
  let outstandingPaise = 0;
  let overduePaise = 0;

  const bucketDefs = [
    { label: "Current / Upcoming", paise: 0, count: 0 },
    { label: "1–30 Days Overdue", paise: 0, count: 0 },
    { label: "31–60 Days Overdue", paise: 0, count: 0 },
    { label: "61–90 Days Overdue", paise: 0, count: 0 },
    { label: "90+ Days Overdue", paise: 0, count: 0 },
  ];

  const asOfMs = Date.parse(`${asOfIso}T00:00:00Z`);

  for (const inv of invoices) {
    if (inv.status === "cancelled" || inv.status === "void") continue;
    billedPaise += inv.total_paise;
    collectedPaise += inv.paid_paise;
    if (inv.balance_paise > 0) {
      outstandingPaise += inv.balance_paise;
      const dueMs = Date.parse(`${inv.due_date.slice(0, 10)}T00:00:00Z`);
      const daysOver = Number.isNaN(dueMs)
        ? 0
        : Math.floor((asOfMs - dueMs) / (1000 * 60 * 60 * 24));
      if (daysOver <= 0) {
        bucketDefs[0]!.paise += inv.balance_paise;
        bucketDefs[0]!.count += 1;
      } else {
        overduePaise += inv.balance_paise;
        if (daysOver <= 30) {
          bucketDefs[1]!.paise += inv.balance_paise;
          bucketDefs[1]!.count += 1;
        } else if (daysOver <= 60) {
          bucketDefs[2]!.paise += inv.balance_paise;
          bucketDefs[2]!.count += 1;
        } else if (daysOver <= 90) {
          bucketDefs[3]!.paise += inv.balance_paise;
          bucketDefs[3]!.count += 1;
        } else {
          bucketDefs[4]!.paise += inv.balance_paise;
          bucketDefs[4]!.count += 1;
        }
      }
    }
  }

  const collectionPct =
    billedPaise > 0 ? Math.round((collectedPaise / billedPaise) * 1000) / 10 : null;

  return {
    billedPaise,
    collectedPaise,
    outstandingPaise,
    overduePaise,
    collectionPct,
    buckets: bucketDefs,
  };
}

export function generateFeeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 150);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFeesCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const errObj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const feesApi = {
  // Fee Heads & Structures
  listHeads: () => apiFetch<{ items: FeeHead[] }>("/api/v1/fees/heads"),

  createHead: (payload: {
    code: string;
    name: string;
    category: FeeHeadCategory;
    is_tax_exempt?: boolean;
    is_refundable?: boolean;
  }) =>
    apiFetch<{ head: FeeHead }>("/api/v1/fees/heads", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listStructures: () => apiFetch<{ items: FeeStructure[] }>("/api/v1/fees/structures"),

  createStructure: (payload: {
    name: string;
    academic_year: string;
    class_label?: string;
    academic_session_id?: string;
    class_id?: string;
    campus_code?: string;
    components: FeeStructureComponent[];
    late_fee_rule?: FeeStructure["late_fee_rule"];
    sibling_discount_rule?: FeeStructure["sibling_discount_rule"];
    reminder_offsets?: number[];
  }) =>
    apiFetch<{ structure: FeeStructure }>("/api/v1/fees/structures", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  setInstallments: (payload: {
    fee_structure_id: string;
    installments: Array<{
      installment_no: number;
      label: string;
      due_date: string;
      amount_paise: number;
      campus_code?: string;
    }>;
  }) =>
    apiFetch<{ items: Array<Record<string, unknown>> }>("/api/v1/fees/installments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createAssignment: (payload: {
    fee_structure_id: string;
    academic_session_id: string;
    scope: "class" | "campus" | "student";
    campus_code?: string;
    class_id?: string;
    student_id?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/assignments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  generateDemands: (payload: {
    fee_structure_id: string;
    student_ids: string[];
    period_label: string;
    due_date: string;
    academic_session_id?: string;
    class_id?: string;
    campus_code?: string;
    installment_id?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/demands", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Payments & Reversals
  recordPayment: (payload: {
    student_id: string;
    amount_paise: number;
    method: PaymentMethod;
    idempotency_key: string;
    provider?: string;
    provider_txn_id?: string;
    reference_no?: string;
    bank_name?: string;
    instrument_date?: string;
    target_invoice_id?: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/payments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reversePayment: (paymentId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/fees/payments/${encodeURIComponent(paymentId)}/reverse`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  // Concessions, Waivers & Adjustments
  listConcessions: () => apiFetch<{ items: ConcessionPolicy[] }>("/api/v1/fees/concessions"),

  createConcession: (payload: {
    code: string;
    name: string;
    concession_type: ConcessionPolicy["concession_type"];
    calc_mode: "bps" | "fixed_paise";
    value: number;
    max_cap_paise?: number | null;
    requires_maker_checker?: boolean;
  }) =>
    apiFetch<{ policy: ConcessionPolicy }>("/api/v1/fees/concessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  requestWaiver: (payload: {
    student_id: string;
    invoice_id: string;
    concession_policy_id?: string;
    waiver_type:
      | "scholarship"
      | "discount"
      | "sibling"
      | "financial_aid"
      | "staff_ward"
      | "late_fee_waiver"
      | "authorized_waiver";
    amount_paise: number;
    reason: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/waivers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideWaiver: (
    waiverId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/fees/waivers/${encodeURIComponent(waiverId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  requestAdjustment: (payload: {
    student_id: string;
    invoice_id: string;
    adjustment_type: "credit" | "debit" | "late_fee_waiver" | "dispute_hold" | "write_off";
    amount_paise: number;
    reason: string;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/adjustments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  decideAdjustment: (
    adjustmentId: string,
    payload: { decision: "approved" | "rejected"; decision_reason: string },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/fees/adjustments/${encodeURIComponent(adjustmentId)}/decide`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // Student Statement & No-Dues
  getStudentStatement: (studentId: string, asOf?: string) => {
    const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
    return apiFetch<StudentStatementResponse>(
      `/api/v1/fees/students/${encodeURIComponent(studentId)}/statement${qs}`,
    );
  },

  getStudentNoDues: (studentId: string, asOf?: string) => {
    const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
    return apiFetch<Record<string, unknown>>(
      `/api/v1/fees/students/${encodeURIComponent(studentId)}/no-dues${qs}`,
    );
  },

  // Reconciliation
  listReconciliationRuns: () =>
    apiFetch<{ items: ReconciliationRun[] }>("/api/v1/fees/reconciliation"),

  reconcileSettlement: (payload: {
    provider: string;
    period_start: string;
    period_end: string;
    lines: Array<{ external_txn_id: string; amount_paise: number }>;
  }) =>
    apiFetch<Record<string, unknown>>("/api/v1/fees/reconciliation", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Existing Payments Gateway & Refunds APIs (never simulated)
  listGatewayOrders: () =>
    apiFetch<{ items?: GatewayOrderRecord[]; data?: GatewayOrderRecord[] }>(
      "/api/v1/payments/orders",
    ),

  listRefunds: () =>
    apiFetch<{ items?: GatewayRefundRecord[]; data?: GatewayRefundRecord[] }>(
      "/api/v1/payments/refunds",
    ),

  approveRefund: (refundId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/payments/refunds/${encodeURIComponent(refundId)}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  rejectRefund: (refundId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/payments/refunds/${encodeURIComponent(refundId)}/reject`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  startDuesPayment: (payload: { student_id: string; invoice_ids?: string[] }) =>
    apiFetch<Record<string, unknown>>("/api/v1/payments/dues/pay", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

/** Split a structure total into four equal quarterly instalments; any paise remainder goes on the last one. */
export function splitQuarterly(
  totalPaise: number,
): Array<{ installment_no: number; label: string; due_date: string; rupees: string }> {
  const base = Math.floor(totalPaise / 4);
  const amounts = [base, base, base, totalPaise - base * 3];
  const meta: Array<[string, string]> = [
    ["Q1 (Apr–Jun)", "2026-04-15"],
    ["Q2 (Jul–Sep)", "2026-07-15"],
    ["Q3 (Oct–Dec)", "2026-10-15"],
    ["Q4 (Jan–Mar)", "2027-01-15"],
  ];
  return meta.map(([label, due_date], i) => {
    const paise = amounts[i] ?? 0;
    const rupees = paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
    return { installment_no: i + 1, label, due_date, rupees };
  });
}
