import type { FeeReceiptData } from "@/components/print";

/**
 * Backend-aligned invoice/schedule status (`open` | `partial` | `paid` | `void`)
 * plus explicit `overdue` when reported by a schedule view or past due date in IST.
 */
export type FeeLineStatus = "open" | "partial" | "paid" | "void" | "overdue";

/**
 * Backend-aligned payment order / ledger status (`payment_gateway_orders` + `fee_payments`).
 * Only `captured` and `succeeded` represent settled payments.
 */
export type FeePaymentRecordStatus =
  | "created"
  | "attempted"
  | "pending"
  | "authorized"
  | "captured"
  | "succeeded"
  | "failed"
  | "refunded"
  | "partially_refunded"
  | "reversed";

export interface ParentWardSummary {
  studentId: string;
  studentName: string;
  className?: string | null;
  section?: string | null;
  admissionNo?: string | null;
  rollNo?: string | null;
}

/**
 * Every monetary property (`*Paise`) stores an exact **integer paise** value
 * (1 INR = 100 paise), matching `student_invoices`, `fee_payments`, and `lib/modules/finance/money.ts`.
 */
export interface FeeLineItem {
  id: string;
  studentId: string;
  title: string;
  category?: string | null;
  invoiceNo?: string | null;
  periodLabel?: string | null;
  dueDate?: string | null;
  /** Gross assessed fee amount in integer paise (`gross_paise`). */
  assessedPaise: number;
  /** Sibling discount / concession / waiver in integer paise (`sibling_discount_paise`). */
  concessionPaise?: number | null;
  /** Late fee / fine applied in integer paise (`late_fee_paise`). */
  finePaise?: number | null;
  /** Settled payment already allocated to this line item in integer paise (`paid_paise`). */
  paidPaise: number;
  /** Optional authoritative server `balance_paise` override; derived via integer paise arithmetic if omitted. */
  balancePaise?: number | null;
  status: FeeLineStatus;
  notes?: string | null;
  /** Verified receipt number once payment settles. */
  receiptNo?: string | null;
  receiptDateIso?: string | null;
  /** Optional full print-ready receipt payload delegatable to `FeeReceiptTemplate`. */
  receiptData?: FeeReceiptData | null;
}

/**
 * Represents either a settled `fee_payments` row or a `payment_gateway_orders` record.
 * Every monetary field stores exact **integer paise**.
 */
export interface FeePaymentRecord {
  id: string;
  studentId: string;
  /** Amount in integer paise (`amount_paise`). */
  amountPaise: number;
  /** Convenience fee borne by payer/school in integer paise (`convenience_fee_paise`), if applicable. */
  convenienceFeePaise?: number | null;
  method?: string | null;
  provider?: string | null;
  /** Gateway order/txn reference or verified receipt reference. */
  referenceNo?: string | null;
  status: FeePaymentRecordStatus;
  /** Timestamp ISO (`captured_at ?? received_at ?? created_at`). */
  timestampIso: string;
  /** Verified receipt number (present only when receipt is actually issued). */
  receiptNo?: string | null;
  feePaymentId?: string | null;
  receiptData?: FeeReceiptData | null;
}

export interface PaymentActionResult {
  /** Payment initiation must NEVER imply settled payment unless `outcome === "confirmed"` is returned by a verified server response. */
  outcome: "pending_confirmation" | "confirmed" | "failed";
  message?: string | null;
  referenceNo?: string | null;
  receiptNo?: string | null;
}

export type ReceiptTriggerPayload =
  | {
      source: "fee_item";
      ward: ParentWardSummary;
      receiptNo: string;
      item: FeeLineItem;
      receiptData?: FeeReceiptData | null;
    }
  | {
      source: "payment_record";
      ward: ParentWardSummary;
      receiptNo: string;
      record: FeePaymentRecord;
      receiptData?: FeeReceiptData | null;
    };

export interface ParentFeeWorkspaceProps {
  schoolName?: string | null;
  academicSession?: string | null;
  guardianName?: string | null;
  wards: readonly ParentWardSummary[];
  /** Controlled selected ward ID. If omitted, component manages selection locally. */
  selectedWardId?: string;
  onSelectWard?: (studentId: string) => void;
  feeItems: readonly FeeLineItem[];
  /** When `false`, indicates the school itemized fee ledger endpoint/data is not loaded rather than empty dues. */
  feeItemsAvailable?: boolean;
  feeItemsUnavailableReason?: string | null;
  paymentRecords: readonly FeePaymentRecord[];
  paymentRecordsAvailable?: boolean;
  paymentsUnavailableReason?: string | null;
  /** Only shown alongside Paid stat when a verified billing cycle label is supplied (e.g. "Term 1 · 2026-27"). */
  paymentCycleLabel?: string | null;
  loading?: boolean;
  error?: string | null;
  /** Non-blocking banner shown when a background refresh fails while cached records are visible. */
  staleError?: string | null;
  authState?: "ok" | "unauthorized" | "forbidden";
  onRetry?: () => void;
  onSelectPayItem?: (
    item: FeeLineItem,
    ward: ParentWardSummary
  ) => Promise<PaymentActionResult | void>;
  onViewReceipt?: (payload: ReceiptTriggerPayload) => void;
  className?: string;
}
