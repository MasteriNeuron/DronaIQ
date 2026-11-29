import {
  formatInrCompactFromPaise,
  formatInrFromPaise,
  formatIstDate,
  formatIstDateTime,
  getIstTodayYmd,
} from "@/lib/portal/format";
import type {
  FeeLineItem,
  FeeLineStatus,
  FeePaymentRecordStatus,
} from "./types";

export {
  formatInrCompactFromPaise,
  formatInrFromPaise,
  formatIstDate,
  formatIstDateTime,
  getIstTodayYmd,
};

function toSafeIntPaise(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.trunc(value);
}

/**
 * Exact integer-paise remaining balance:
 * `assessed + fine - concession - paid`, clamped at `0` for display unless negative overpayment exists on ledger.
 * Uses `item.balancePaise` directly if supplied and valid integer.
 */
export function computeFeeLineBalancePaise(item: FeeLineItem): number {
  if (
    typeof item.balancePaise === "number" &&
    Number.isSafeInteger(item.balancePaise)
  ) {
    return Math.max(0, item.balancePaise);
  }
  const assessed = toSafeIntPaise(item.assessedPaise);
  const fine = toSafeIntPaise(item.finePaise);
  const concession = toSafeIntPaise(item.concessionPaise);
  const paid = toSafeIntPaise(item.paidPaise);
  return Math.max(0, assessed + fine - concession - paid);
}

/**
 * Extracts `YYYY-MM-DD` in `Asia/Kolkata` for comparing due dates without timezone drift.
 */
function toIstYmd(isoOrDate: string | null | undefined): string | null {
  if (!isoOrDate || typeof isoOrDate !== "string") return null;
  const trimmed = isoOrDate.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return getIstTodayYmd(parsed);
}

/**
 * Resolves effective parent-facing status strictly from authoritative line state & IST due date.
 */
export function resolveEffectiveFeeStatus(
  item: FeeLineItem,
  todayIstYmd: string = getIstTodayYmd()
): FeeLineStatus {
  if (item.status === "void") return "void";
  if (item.status === "paid") return "paid";
  if (item.status === "overdue") return "overdue";

  const remaining = computeFeeLineBalancePaise(item);
  if (remaining <= 0 && item.paidPaise > 0) {
    return "paid";
  }

  const dueYmd = toIstYmd(item.dueDate);
  if (dueYmd && dueYmd < todayIstYmd && remaining > 0) {
    return "overdue";
  }

  return item.status;
}

export function isPaymentConfirmedStatus(
  status: FeePaymentRecordStatus
): boolean {
  return status === "captured" || status === "succeeded";
}

export function isPaymentPendingStatus(
  status: FeePaymentRecordStatus
): boolean {
  return status === "created" || status === "attempted" || status === "pending" || status === "authorized";
}
