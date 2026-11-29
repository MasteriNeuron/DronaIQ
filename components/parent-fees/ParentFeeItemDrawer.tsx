"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Clock, Info, X } from "lucide-react";
import styles from "./ClearPay.module.css";
import {
  computeFeeLineBalancePaise,
  formatInrFromPaise,
  formatIstDate,
  resolveEffectiveFeeStatus,
} from "./format";
import { ParentReceiptAction } from "./ParentReceiptAction";
import type {
  FeeLineItem,
  ParentWardSummary,
  PaymentActionResult,
  ReceiptTriggerPayload,
} from "./types";

export interface ParentFeeItemDrawerProps {
  item: FeeLineItem | null;
  ward: ParentWardSummary | null;
  onClose: () => void;
  onSelectPayItem?: (
    item: FeeLineItem,
    ward: ParentWardSummary
  ) => Promise<PaymentActionResult | void>;
  onViewReceipt?: (payload: ReceiptTriggerPayload) => void;
}

export function ParentFeeItemDrawer(props: ParentFeeItemDrawerProps) {
  if (!props.item || !props.ward) {
    return null;
  }
  return (
    <ParentFeeItemDrawerInner
      key={`${props.ward.studentId}-${props.item.id}`}
      {...props}
      item={props.item}
      ward={props.ward}
    />
  );
}

function ParentFeeItemDrawerInner({
  item,
  ward,
  onClose,
  onSelectPayItem,
  onViewReceipt,
}: Omit<ParentFeeItemDrawerProps, "item" | "ward"> & {
  item: FeeLineItem;
  ward: ParentWardSummary;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [paying, setPaying] = useState(false);
  const [payResult, setPayResult] = useState<PaymentActionResult | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const effectiveStatus = resolveEffectiveFeeStatus(item);
  const remainingPaise = computeFeeLineBalancePaise(item);
  const concessionPaise =
    typeof item.concessionPaise === "number" && item.concessionPaise > 0
      ? Math.trunc(item.concessionPaise)
      : 0;
  const finePaise =
    typeof item.finePaise === "number" && item.finePaise > 0
      ? Math.trunc(item.finePaise)
      : 0;

  const isConfirmedPaid = effectiveStatus === "paid";
  const receiptPayload: ReceiptTriggerPayload | null =
    isConfirmedPaid && item.receiptNo?.trim()
      ? {
          source: "fee_item",
          ward,
          receiptNo: item.receiptNo.trim(),
          item,
          receiptData: item.receiptData,
        }
      : null;

  async function handlePayClick() {
    if (!onSelectPayItem || paying || remainingPaise <= 0) return;
    setPaying(true);
    setPayError(null);
    setPayResult(null);
    try {
      const outcome = await onSelectPayItem(item, ward);
      if (outcome) {
        setPayResult(outcome);
      } else {
        setPayResult({
          outcome: "pending_confirmation",
          message: "Your payment is awaiting confirmation.",
        });
      }
    } catch (err) {
      setPayError(
        err instanceof Error
          ? err.message
          : "Unable to initiate payment right now. No amount has been charged."
      );
    } finally {
      setPaying(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clearpay-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-[#17243D]/45 backdrop-blur-xs"
    >
      <div
        className={`${styles.drawerSlide} flex h-full w-full max-w-lg flex-col bg-white shadow-2xl`}
      >
        {/* Frosted Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#1648C7]">
              {ward.studentName}
              {item.invoiceNo ? ` · ${item.invoiceNo}` : ""}
            </p>
            <h2
              id="clearpay-drawer-title"
              className="mt-1 text-lg font-bold text-[#17243D]"
            >
              {item.title}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close fee breakdown drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#17243D] transition hover:bg-[#EAF4FC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3978EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Solid White Breakdown Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {payError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#B91C1C]/35 bg-[#FCE9E5] p-4 text-xs font-semibold text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{payError}</span>
            </div>
          ) : null}

          {payResult ? (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-2xl border p-4 text-xs font-semibold ${
                payResult.outcome === "confirmed"
                  ? "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]"
                  : payResult.outcome === "failed"
                    ? "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]"
                    : "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]"
              }`}
            >
              {payResult.outcome === "confirmed" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : payResult.outcome === "failed" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p>
                  {payResult.message?.trim() ||
                    (payResult.outcome === "pending_confirmation"
                      ? "Your payment is awaiting confirmation."
                      : payResult.outcome === "confirmed"
                        ? "Payment confirmed."
                        : "Payment was not completed.")}
                </p>
                {payResult.referenceNo ? (
                  <p className="mt-1 font-mono text-[11px]">
                    Reference: {payResult.referenceNo}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Fee Math Summary */}
          <section aria-labelledby="clearpay-math-heading">
            <h3
              id="clearpay-math-heading"
              className="text-xs font-bold uppercase tracking-wider text-[#64748B]"
            >
              Fee Calculation (Exact INR)
            </h3>

            <dl className="mt-2.5 space-y-2.5 rounded-2xl border border-[#E4E8F1] bg-white p-4 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#64748B]">Assessed Fee Amount</dt>
                <dd className="font-semibold text-[#17243D] tabular-nums">
                  {formatInrFromPaise(item.assessedPaise)}
                </dd>
              </div>

              {concessionPaise > 0 ? (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#087F63]">Less: Concession / Sibling Discount</dt>
                  <dd className="font-semibold text-[#087F63] tabular-nums">
                    -{formatInrFromPaise(concessionPaise)}
                  </dd>
                </div>
              ) : null}

              {finePaise > 0 ? (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#B91C1C]">Add: Late Fee / Fine</dt>
                  <dd className="font-semibold text-[#B91C1C] tabular-nums">
                    +{formatInrFromPaise(finePaise)}
                  </dd>
                </div>
              ) : null}

              {item.paidPaise > 0 ? (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#087F63]">Less: Paid to Date</dt>
                  <dd className="font-semibold text-[#087F63] tabular-nums">
                    -{formatInrFromPaise(item.paidPaise)}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-4 border-t border-[#E4E8F1] pt-3">
                <dt className="font-bold text-[#17243D]">Remaining Payable Balance</dt>
                <dd className="text-lg font-bold text-[#17243D] tabular-nums">
                  {formatInrFromPaise(remainingPaise)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Schedule Metadata */}
          <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-4 text-xs">
            <div>
              <dt className="font-medium text-[#64748B]">Current Status</dt>
              <dd className="mt-0.5 font-bold uppercase text-[#17243D]">
                {effectiveStatus}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-[#64748B]">Due Date</dt>
              <dd className="mt-0.5 font-semibold text-[#17243D]">
                {item.dueDate ? formatIstDate(item.dueDate) : "Not specified"}
              </dd>
            </div>
            {item.periodLabel ? (
              <div>
                <dt className="font-medium text-[#64748B]">Billing Period</dt>
                <dd className="mt-0.5 font-medium text-[#17243D]">
                  {item.periodLabel}
                </dd>
              </div>
            ) : null}
            {item.category ? (
              <div>
                <dt className="font-medium text-[#64748B]">Fee Category</dt>
                <dd className="mt-0.5 font-medium text-[#17243D]">{item.category}</dd>
              </div>
            ) : null}
          </dl>

          {item.notes?.trim() ? (
            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-4 text-xs leading-relaxed text-[#64748B]">
              {item.notes.trim()}
            </div>
          ) : null}

          {/* Receipt or Honest Payment Action */}
          <section className="space-y-3 border-t border-[#E4E8F1] pt-4">
            {receiptPayload ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#087F63]/30 bg-[#DDF3E9]/60 p-4">
                <div>
                  <p className="text-xs font-bold text-[#087F63]">
                    Receipt Issued · {receiptPayload.receiptNo}
                  </p>
                  {item.receiptDateIso ? (
                    <p className="mt-0.5 text-[11px] text-[#17243D]">
                      Settled on {formatIstDate(item.receiptDateIso)}
                    </p>
                  ) : null}
                </div>
                <ParentReceiptAction
                  payload={receiptPayload}
                  onViewReceipt={onViewReceipt}
                />
              </div>
            ) : null}

            {remainingPaise > 0 && effectiveStatus !== "void" ? (
              onSelectPayItem ? (
                <button
                  type="button"
                  disabled={paying}
                  onClick={handlePayClick}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1648C7] px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#3978EE] disabled:opacity-60"
                >
                  <span>
                    {paying
                      ? "Initiating Payment..."
                      : `Pay ${formatInrFromPaise(remainingPaise)} Online`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex items-start gap-2 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-4 text-xs font-medium text-[#17243D]">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#0E7490]"
                    aria-hidden="true"
                  />
                  <span>
                    Online payment is not available here yet. Please pay via your
                    school&apos;s designated fee counter or enabled payment portal.
                  </span>
                </div>
              )
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
