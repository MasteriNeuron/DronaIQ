import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ReceiptIndianRupee,
  RotateCcw,
} from "lucide-react";
import {
  formatInrFromPaise,
  formatIstDateTime,
  isPaymentConfirmedStatus,
  isPaymentPendingStatus,
} from "./format";
import { ParentReceiptAction } from "./ParentReceiptAction";
import type {
  FeePaymentRecord,
  FeePaymentRecordStatus,
  ParentWardSummary,
  ReceiptTriggerPayload,
} from "./types";

export interface ParentPaymentHistoryCardProps {
  ward: ParentWardSummary;
  records: readonly FeePaymentRecord[];
  paymentRecordsAvailable: boolean;
  paymentsUnavailableReason?: string | null;
  onViewReceipt?: (payload: ReceiptTriggerPayload) => void;
}

const RECORD_STATUS_META: Record<
  FeePaymentRecordStatus,
  { label: string; className: string }
> = {
  captured: {
    label: "Paid",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  succeeded: {
    label: "Paid",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  authorized: {
    label: "Awaiting Confirmation",
    className: "border-[#3978EE]/35 bg-[#EAF4FC] text-[#0E7490]",
  },
  created: {
    label: "Pending",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  attempted: {
    label: "Pending",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  pending: {
    label: "Pending",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  failed: {
    label: "Failed",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  refunded: {
    label: "Refunded",
    className: "border-[#E4E8F1] bg-[#F5F7FC] text-[#64748B]",
  },
  partially_refunded: {
    label: "Partial Refund",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  reversed: {
    label: "Reversed",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
};

function renderRecordIcon(status: FeePaymentRecordStatus) {
  if (isPaymentConfirmedStatus(status)) {
    return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (isPaymentPendingStatus(status)) {
    return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "refunded" || status === "partially_refunded" || status === "reversed") {
    return <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function ParentPaymentHistoryCard({
  ward,
  records,
  paymentRecordsAvailable,
  paymentsUnavailableReason,
  onViewReceipt,
}: ParentPaymentHistoryCardProps) {
  return (
    <section
      aria-labelledby="clearpay-history-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E8F1] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#1648C7]">
            Transactions &amp; Receipts
          </p>
          <h2
            id="clearpay-history-heading"
            className="mt-1 text-xl font-bold tracking-tight text-[#17243D]"
          >
            Payment History
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Payment gateway orders and confirmed fee receipts for {ward.studentName}.
          </p>
        </div>

        {paymentRecordsAvailable && records.length > 0 ? (
          <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F5F7FC] px-3 py-1 text-xs font-semibold text-[#17243D] tabular-nums">
            {records.length} record{records.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>

      {!paymentRecordsAvailable ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-6 text-center">
          <ReceiptIndianRupee
            className="mx-auto h-7 w-7 text-[#0E7490]"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-bold text-[#17243D]">
            Payment history unavailable
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {paymentsUnavailableReason ||
              "Payment records are not accessible right now."}
          </p>
        </div>
      ) : records.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-7 text-center">
          <ReceiptIndianRupee
            className="mx-auto h-7 w-7 text-[#64748B]"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-bold text-[#17243D]">
            No confirmed payments are recorded in this view yet.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Completed fee payments and downloadable receipts for {ward.studentName} will
            appear here once settled.
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {records.map((record) => {
            const meta = RECORD_STATUS_META[record.status] ?? {
              label: record.status,
              className: "border-[#E4E8F1] bg-[#F5F7FC] text-[#64748B]",
            };
            const confirmed = isPaymentConfirmedStatus(record.status);
            const receiptPayload: ReceiptTriggerPayload | null =
              confirmed && record.receiptNo?.trim()
                ? {
                    source: "payment_record",
                    ward,
                    receiptNo: record.receiptNo.trim(),
                    record,
                    receiptData: record.receiptData,
                  }
                : null;

            return (
              <li
                key={record.id}
                className="flex flex-col gap-3 rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-base font-bold text-[#17243D] tabular-nums">
                      {formatInrFromPaise(record.amountPaise)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.className}`}
                    >
                      {renderRecordIcon(record.status)}
                      <span>{meta.label}</span>
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                    <span>{formatIstDateTime(record.timestampIso)}</span>
                    {record.method || record.provider ? (
                      <span className="uppercase">
                        {[record.method, record.provider].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                    {record.referenceNo ? (
                      <span className="font-mono text-[11px] text-[#17243D]">
                        Ref: {record.referenceNo}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {receiptPayload ? (
                    <ParentReceiptAction
                      payload={receiptPayload}
                      onViewReceipt={onViewReceipt}
                      compact
                    />
                  ) : confirmed && record.receiptNo ? (
                    <span className="rounded-full border border-[#E4E8F1] bg-[#F5F7FC] px-3 py-1 font-mono text-[11px] font-semibold text-[#17243D]">
                      Receipt {record.receiptNo}
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
