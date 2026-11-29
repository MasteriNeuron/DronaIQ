"use client";

import { formatInrFromPaise, formatIstDate } from "@/lib/portal/format";
import { AmountSummary } from "./AmountSummary";
import { DocumentMetaGrid } from "./DocumentMetaGrid";
import { DocumentTitle } from "./DocumentTitle";
import { PrintDocumentShell } from "./PrintDocumentShell";
import styles from "./PrintDocumentShell.module.css";
import { PrintTable, type PrintTableColumn } from "./PrintTable";
import { SchoolLetterhead } from "./SchoolLetterhead";
import { SignatureBlock } from "./SignatureBlock";
import { StudentInfoPanel } from "./StudentInfoPanel";
import type {
  DocumentSignature,
  FeeLineItem,
  FeePaymentMethod,
  FeePaymentStatus,
  FeeReceiptData,
  MetaFieldItem,
} from "./types";

export interface FeeReceiptTemplateProps {
  data: FeeReceiptData;
  /** Wraps in A4 `PrintDocumentShell` with toolbar when `true` (default). */
  standalone?: boolean;
  className?: string;
}

const METHOD_LABEL: Record<FeePaymentMethod, string> = {
  upi: "UPI",
  upi_qr: "UPI QR",
  upi_autopay: "UPI AutoPay",
  neft: "NEFT / Bank Transfer",
  bank_transfer: "Bank Transfer / NEFT",
  cash: "Cash",
  cheque: "Cheque",
  gateway: "Payment Gateway",
  razorpay: "Razorpay Gateway",
  cashfree: "Cashfree Gateway",
  upi_direct: "Direct UPI",
  other: "Other",
};

const STATUS_BADGE: Record<FeePaymentStatus, { label: string; cls: string }> = {
  succeeded: { label: "Paid", cls: "border-[#15803D]/30 bg-[#DDF1E8] text-[#14283F]" },
  captured: { label: "Paid", cls: "border-[#15803D]/30 bg-[#DDF1E8] text-[#14283F]" },
  pending: { label: "Pending", cls: "border-[#CBD5E1] bg-[#FFF2CC] text-[#14283F]" },
  reversed: { label: "Reversed", cls: "border-[#ED7775]/40 bg-[#FCE9E8] text-[#9A3412]" },
  refunded: { label: "Refunded", cls: "border-[#ED7775]/40 bg-[#FCE9E8] text-[#9A3412]" },
};

function ReceiptCopy({
  data,
  copyLabel,
  compact,
}: {
  data: FeeReceiptData;
  copyLabel?: "SCHOOL COPY" | "PARENT / STUDENT COPY";
  compact: boolean;
}) {
  const statusBadge = data.status ? STATUS_BADGE[data.status] : null;
  const formattedDate = formatIstDate(data.receiptDateIso);

  const metaItems: MetaFieldItem[] = [
    { label: "Receipt No.", value: data.receiptNo, mono: true, tone: "blue" },
    { label: "Receipt Date", value: formattedDate },
    { label: "Academic Session", value: data.academicSession },
    { label: "Payment Method", value: METHOD_LABEL[data.paymentMethod] },
    { label: "Transaction Reference", value: data.transactionRef, mono: true },
  ];

  const columns: PrintTableColumn<FeeLineItem>[] = [
    {
      key: "description",
      header: "Fee Description",
      render: (row) => (
        <div>
          <span className="font-medium text-[#111827]">{row.description}</span>
          {row.periodLabel ? (
            <span className="ml-2 text-[11px] text-[#64748B]">({row.periodLabel})</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount (INR)",
      align: "right",
      widthClass: "w-36",
      render: (row) => (
        <span className="font-semibold text-[#14283F]">
          {Number.isSafeInteger(row.amountPaise)
            ? formatInrFromPaise(row.amountPaise)
            : "Invalid Amount"}
        </span>
      ),
    },
  ];

  const optionalAdjustments: MetaFieldItem[] = [];
  if (
    typeof data.concessionPaise === "number" &&
    Number.isSafeInteger(data.concessionPaise) &&
    data.concessionPaise > 0
  ) {
    optionalAdjustments.push({
      label: "Concession / Scholarship",
      value: `-${formatInrFromPaise(data.concessionPaise)}`,
      tone: "mint",
    });
  }
  if (
    typeof data.finePaise === "number" &&
    Number.isSafeInteger(data.finePaise) &&
    data.finePaise > 0
  ) {
    optionalAdjustments.push({
      label: "Late Fee / Fine",
      value: formatInrFromPaise(data.finePaise),
      tone: "coral",
    });
  }
  if (
    typeof data.balanceDuePaise === "number" &&
    Number.isSafeInteger(data.balanceDuePaise)
  ) {
    optionalAdjustments.push({
      label: "Remaining Balance Due",
      value: formatInrFromPaise(data.balanceDuePaise),
      tone: data.balanceDuePaise > 0 ? "yellow" : "mint",
    });
  }

  const signatures: DocumentSignature[] = [
    {
      roleLabel: "Cashier / Fee Desk",
      signerName: data.cashierName ?? null,
    },
    {
      roleLabel: data.authorisedSignatoryLabel?.trim() || "Authorised Signatory",
    },
  ];

  return (
    <section className={`${compact ? "space-y-3" : "space-y-4"}`}>
      <SchoolLetterhead {...data.institution} compact={compact} />

      <DocumentTitle
        title="FEE PAYMENT RECEIPT"
        subtitle={
          data.academicSession
            ? `Academic Session ${data.academicSession}`
            : "Official School Fee Receipt"
        }
        compact={compact}
        badge={
          <div className="flex items-center gap-2">
            {copyLabel ? (
              <span className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#14283F]">
                {copyLabel}
              </span>
            ) : null}
            {statusBadge ? (
              <span
                className={`rounded-md border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
            ) : null}
          </div>
        }
      />

      <DocumentMetaGrid items={metaItems} columns={3} variant="plain" compact={compact} />

      <StudentInfoPanel
        studentName={data.student.studentName}
        admissionNo={data.student.admissionNo}
        className={data.student.className}
        section={data.student.section}
        rollNo={data.student.rollNo}
        guardianName={data.guardianName}
        guardianPhone={data.guardianPhone}
        compact={compact}
      />

      <PrintTable
        caption="Itemised fee particulars"
        columns={columns}
        rows={data.items}
        rowKey={(row, idx) => row.id ?? `${row.description}-${idx}`}
        emptyMessage="No fee line items supplied."
        compact={compact}
      />

      {optionalAdjustments.length > 0 ? (
        <DocumentMetaGrid
          items={optionalAdjustments}
          columns={3}
          variant="plain"
          compact={compact}
        />
      ) : null}

      <AmountSummary
        label="Total Amount Paid"
        amountPaise={data.totalPaidPaise}
        tone={data.status === "reversed" || data.status === "refunded" ? "blue" : "mint"}
        caption={
          data.transactionRef
            ? `${METHOD_LABEL[data.paymentMethod]} · Ref ${data.transactionRef}`
            : METHOD_LABEL[data.paymentMethod]
        }
        compact={compact}
      />

      {data.remarks?.trim() ? (
        <p className="rounded-lg border border-[#CBD5E1] bg-[#F1F5F9]/60 px-3 py-2 text-xs text-[#64748B]">
          <span className="font-semibold text-[#14283F]">Remarks:</span> {data.remarks.trim()}
        </p>
      ) : null}

      <div className={`${styles.avoidBreak} space-y-2`}>
        <SignatureBlock signatures={signatures} compact={compact} />
        <p className="border-t border-[#CBD5E1]/70 pt-2 text-center text-[10px] text-[#64748B]">
          This is a computer-generated fee receipt. Subject to realisation in case of cheque or bank clearing.
        </p>
      </div>
    </section>
  );
}

/**
 * Institutional A4 Fee Payment Receipt supporting Single and Dual-Copy (School + Parent/Student) printing.
 */
export function FeeReceiptTemplate({
  data,
  standalone = true,
  className = "",
}: FeeReceiptTemplateProps) {
  const isDual = Boolean(data.dualCopy);

  const body = isDual ? (
    <div>
      <div className={styles.avoidBreak}>
        <ReceiptCopy data={data} copyLabel="SCHOOL COPY" compact />
      </div>
      <div className={styles.tearLine} aria-hidden="true" />
      <div className={styles.avoidBreak}>
        <ReceiptCopy data={data} copyLabel="PARENT / STUDENT COPY" compact />
      </div>
    </div>
  ) : (
    <ReceiptCopy data={data} compact={false} />
  );

  if (!standalone) {
    return <div className={className}>{body}</div>;
  }

  return (
    <PrintDocumentShell
      documentLabel={`Fee Receipt ${data.receiptNo}`}
      helperText={
        isDual
          ? "Dual-copy A4 layout: School Copy and Parent / Student Copy."
          : "Single-copy A4 fee payment receipt."
      }
      className={className}
    >
      {body}
    </PrintDocumentShell>
  );
}
