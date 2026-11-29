import { CalendarClock, CheckCircle2, Clock, Wallet } from "lucide-react";
import {
  computeFeeLineBalancePaise,
  formatInrCompactFromPaise,
  formatInrFromPaise,
  formatIstDate,
  isPaymentConfirmedStatus,
  resolveEffectiveFeeStatus,
} from "./format";
import type { FeeLineItem, FeePaymentRecord } from "./types";

export interface ParentFeeOverviewStripProps {
  feeItems: readonly FeeLineItem[];
  feeItemsAvailable: boolean;
  paymentRecords: readonly FeePaymentRecord[];
  paymentRecordsAvailable: boolean;
  paymentCycleLabel?: string | null;
}

export function ParentFeeOverviewStrip({
  feeItems,
  feeItemsAvailable,
  paymentRecords,
  paymentRecordsAvailable,
  paymentCycleLabel,
}: ParentFeeOverviewStripProps) {
  const activeItems = feeItems.filter((item) => item.status !== "void");
  const unpaidItems = activeItems.filter((item) => {
    const status = resolveEffectiveFeeStatus(item);
    return (
      status !== "paid" &&
      status !== "void" &&
      computeFeeLineBalancePaise(item) > 0
    );
  });

  const outstandingPaise = unpaidItems.reduce(
    (sum, item) => sum + computeFeeLineBalancePaise(item),
    0
  );

  const overdueItems = unpaidItems.filter(
    (item) => resolveEffectiveFeeStatus(item) === "overdue"
  );
  const overduePaise = overdueItems.reduce(
    (sum, item) => sum + computeFeeLineBalancePaise(item),
    0
  );

  const nextDueItem =
    [...unpaidItems]
      .filter((item) => Boolean(item.dueDate))
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))[0] ?? null;

  // Paid amount uses confirmed payment records when available, else falls back to item.paidPaise if fee ledger loaded
  const confirmedPayments = paymentRecords.filter((rec) =>
    isPaymentConfirmedStatus(rec.status)
  );
  const hasPaidTelemetry = paymentRecordsAvailable || feeItemsAvailable;
  const paidTotalPaise = paymentRecordsAvailable
    ? confirmedPayments.reduce((sum, rec) => sum + Math.trunc(rec.amountPaise), 0)
    : activeItems.reduce((sum, item) => sum + Math.trunc(item.paidPaise), 0);

  const paidHeading = paymentCycleLabel?.trim()
    ? `Paid This Cycle (${paymentCycleLabel.trim()})`
    : "Confirmed Paid";

  return (
    <section
      aria-label="Fee summary metrics"
      className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* 1. Outstanding Balance */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Outstanding Balance</p>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#DDF1FA] text-[#1648C7]">
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p
          className="mt-3 text-2xl font-bold tracking-tight text-[#17243D] tabular-nums"
          title={
            feeItemsAvailable ? formatInrFromPaise(outstandingPaise) : undefined
          }
        >
          {feeItemsAvailable ? formatInrCompactFromPaise(outstandingPaise) : "—"}
        </p>
        <p className="mt-1.5 text-xs text-[#64748B]">
          {feeItemsAvailable
            ? unpaidItems.length > 0
              ? `Exact: ${formatInrFromPaise(outstandingPaise)}`
              : activeItems.length > 0
                ? "Zero outstanding dues"
                : "No fee records assigned"
            : "Fee ledger not loaded"}
        </p>
      </article>

      {/* 2. Paid Amount */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">{paidHeading}</p>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#DDF3E9] text-[#087F63]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p
          className="mt-3 text-2xl font-bold tracking-tight text-[#17243D] tabular-nums"
          title={hasPaidTelemetry ? formatInrFromPaise(paidTotalPaise) : undefined}
        >
          {hasPaidTelemetry ? formatInrCompactFromPaise(paidTotalPaise) : "—"}
        </p>
        <p className="mt-1.5 text-xs text-[#64748B]">
          {hasPaidTelemetry
            ? confirmedPayments.length > 0
              ? `${confirmedPayments.length} settled transaction${confirmedPayments.length === 1 ? "" : "s"}`
              : `Exact: ${formatInrFromPaise(paidTotalPaise)}`
            : "Payment data unavailable"}
        </p>
      </article>

      {/* 3. Overdue Fees */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Overdue Fees</p>
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
              overdueItems.length > 0
                ? "bg-[#FCE9E5] text-[#B91C1C]"
                : "bg-[#F5F7FC] text-[#64748B]"
            }`}
          >
            <Clock className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p
          className={`mt-3 text-2xl font-bold tracking-tight tabular-nums ${
            overdueItems.length > 0 ? "text-[#B91C1C]" : "text-[#17243D]"
          }`}
          title={feeItemsAvailable ? formatInrFromPaise(overduePaise) : undefined}
        >
          {feeItemsAvailable ? formatInrCompactFromPaise(overduePaise) : "—"}
        </p>
        <p className="mt-1.5 text-xs text-[#64748B]">
          {feeItemsAvailable
            ? overdueItems.length > 0
              ? `${overdueItems.length} overdue item${overdueItems.length === 1 ? "" : "s"}`
              : "No overdue items"
            : "Overdue status not loaded"}
        </p>
      </article>

      {/* 4. Next Due Date */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Next Due Date</p>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDEBFF] text-[#1648C7]">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-3 text-xl font-bold tracking-tight text-[#17243D]">
          {feeItemsAvailable
            ? nextDueItem?.dueDate
              ? formatIstDate(nextDueItem.dueDate)
              : "No upcoming dues."
            : "—"}
        </p>
        <p className="mt-1.5 truncate text-xs text-[#64748B]">
          {nextDueItem ? nextDueItem.title : "All scheduled deadlines clear"}
        </p>
      </article>
    </section>
  );
}
