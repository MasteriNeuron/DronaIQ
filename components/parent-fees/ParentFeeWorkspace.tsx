"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";
import styles from "./ClearPay.module.css";
import { ParentFeeHeader } from "./ParentFeeHeader";
import { ParentFeeItemDrawer } from "./ParentFeeItemDrawer";
import { ParentFeeOverviewStrip } from "./ParentFeeOverviewStrip";
import {
  type FeeScheduleFilter,
  ParentFeeScheduleList,
} from "./ParentFeeScheduleList";
import { ParentOutstandingBalanceCard } from "./ParentOutstandingBalanceCard";
import { ParentPaymentHistoryCard } from "./ParentPaymentHistoryCard";
import { ParentWardSwitcher } from "./ParentWardSwitcher";
import type {
  FeeLineItem,
  ParentFeeWorkspaceProps,
  PaymentActionResult,
} from "./types";

export function ParentFeeWorkspace({
  schoolName,
  academicSession,
  guardianName,
  wards,
  selectedWardId: controlledWardId,
  onSelectWard,
  feeItems,
  feeItemsAvailable = true,
  feeItemsUnavailableReason,
  paymentRecords,
  paymentRecordsAvailable = true,
  paymentsUnavailableReason,
  paymentCycleLabel,
  loading = false,
  error = null,
  staleError = null,
  authState = "ok",
  onRetry,
  onSelectPayItem,
  onViewReceipt,
  className = "",
}: ParentFeeWorkspaceProps) {
  const [uncontrolledWardId, setUncontrolledWardId] = useState<string>(
    wards[0]?.studentId ?? ""
  );
  const [statusFilter, setStatusFilter] = useState<FeeScheduleFilter>("all");
  const [inspectedItem, setInspectedItem] = useState<FeeLineItem | null>(null);

  const [initiatingPayment, setInitiatingPayment] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<PaymentActionResult | null>(
    null
  );
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const effectiveWardId =
    controlledWardId !== undefined ? controlledWardId : uncontrolledWardId;
  const activeWard =
    wards.find((w) => w.studentId === effectiveWardId) ?? wards[0] ?? null;

  function handleSelectWard(studentId: string) {
    setInspectedItem(null);
    setPaymentFeedback(null);
    setPaymentError(null);
    if (controlledWardId === undefined) {
      setUncontrolledWardId(studentId);
    }
    onSelectWard?.(studentId);
  }

  async function handleHeroPayNextItem(item: FeeLineItem) {
    if (!onSelectPayItem || !activeWard || initiatingPayment) return;
    setInitiatingPayment(true);
    setPaymentFeedback(null);
    setPaymentError(null);
    try {
      const outcome = await onSelectPayItem(item, activeWard);
      if (outcome) {
        setPaymentFeedback(outcome);
      } else {
        setPaymentFeedback({
          outcome: "pending_confirmation",
          message: "Your payment is awaiting confirmation.",
        });
      }
    } catch (err) {
      setPaymentError(
        err instanceof Error
          ? err.message
          : "Unable to initiate online payment right now."
      );
    } finally {
      setInitiatingPayment(false);
    }
  }

  const wardFeeItems = activeWard
    ? feeItems.filter((item) => item.studentId === activeWard.studentId)
    : [];
  const wardPayments = activeWard
    ? paymentRecords.filter((rec) => rec.studentId === activeWard.studentId)
    : [];

  const drawerItem =
    inspectedItem &&
    activeWard &&
    inspectedItem.studentId === activeWard.studentId
      ? inspectedItem
      : null;

  if (authState === "unauthorized") {
    return (
      <div
        className={`rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#1648C7]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#17243D]">Session Expired</h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your authenticated parent session has expired. Please sign in to view school
          fees and receipts.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center rounded-full bg-[#1648C7] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#3978EE]"
        >
          Sign In to Parent Portal
        </Link>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div
        className={`rounded-3xl border border-[#B91C1C]/30 bg-[#FCE9E5]/60 p-8 text-center ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#B91C1C]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#17243D]">
          Access Not Permitted
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your account is not linked with guardian permissions to view these fee
          records.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`${styles.atmosphereGlow} space-y-6 rounded-3xl bg-[#F5F7FC] p-4 text-[#17243D] sm:p-6 ${className}`}
    >
      <ParentFeeHeader
        schoolName={schoolName}
        academicSession={academicSession}
        guardianName={guardianName}
      />

      {staleError ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B45309]/35 bg-[#FFF2DA] px-5 py-3.5 text-xs font-semibold text-[#B45309]"
        >
          <span>
            Showing previously loaded fee records ({staleError}).
          </span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17243D] shadow-xs"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Refresh</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {paymentError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#B91C1C]/35 bg-[#FCE9E5] px-5 py-3.5 text-xs font-semibold text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{paymentError}</span>
        </div>
      ) : null}

      {paymentFeedback ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-2xl border px-5 py-3.5 text-xs font-semibold ${
            paymentFeedback.outcome === "confirmed"
              ? "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]"
              : paymentFeedback.outcome === "failed"
                ? "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]"
                : "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]"
          }`}
        >
          {paymentFeedback.outcome === "confirmed" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : paymentFeedback.outcome === "failed" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div>
            <p>
              {paymentFeedback.message?.trim() ||
                (paymentFeedback.outcome === "pending_confirmation"
                  ? "Your payment is awaiting confirmation."
                  : paymentFeedback.outcome === "confirmed"
                    ? "Payment confirmed."
                    : "Payment could not be completed.")}
            </p>
            {paymentFeedback.referenceNo ? (
              <p className="mt-0.5 font-mono text-[11px]">
                Reference: {paymentFeedback.referenceNo}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-5" aria-busy="true">
          <div className="h-20 animate-pulse rounded-3xl bg-white" />
          <div className="h-52 animate-pulse rounded-3xl bg-[#1648C7]/20" />
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
          <div className="h-56 animate-pulse rounded-3xl bg-white" />
        </div>
      ) : error && wards.length === 0 ? (
        <div
          role="alert"
          className="rounded-3xl border border-[#B91C1C]/35 bg-white p-8 text-center shadow-xs"
        >
          <AlertCircle
            className="mx-auto h-8 w-8 text-[#B91C1C]"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-lg font-bold text-[#17243D]">
            Unable to Load Family Fees
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B]">{error}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#1648C7] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#3978EE]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      ) : !activeWard ? (
        <div className="rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs">
          <Users className="mx-auto h-8 w-8 text-[#64748B]" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-bold text-[#17243D]">
            No Linked Students Found
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B]">
            No children are currently linked to this guardian account in the school
            directory.
          </p>
        </div>
      ) : (
        <>
          <ParentWardSwitcher
            wards={wards}
            selectedWard={activeWard}
            onSelectWard={handleSelectWard}
          />

          <ParentOutstandingBalanceCard
            ward={activeWard}
            items={wardFeeItems}
            feeItemsAvailable={feeItemsAvailable}
            feeItemsUnavailableReason={feeItemsUnavailableReason}
            hasPaymentHandler={Boolean(onSelectPayItem)}
            initiatingPayment={initiatingPayment}
            onSelectPayNextItem={
              onSelectPayItem ? (item) => void handleHeroPayNextItem(item) : undefined
            }
          />

          <ParentFeeOverviewStrip
            feeItems={wardFeeItems}
            feeItemsAvailable={feeItemsAvailable}
            paymentRecords={wardPayments}
            paymentRecordsAvailable={paymentRecordsAvailable}
            paymentCycleLabel={paymentCycleLabel}
          />

          <ParentFeeScheduleList
            ward={activeWard}
            items={wardFeeItems}
            feeItemsAvailable={feeItemsAvailable}
            feeItemsUnavailableReason={feeItemsUnavailableReason}
            statusFilter={statusFilter}
            onChangeStatusFilter={setStatusFilter}
            onInspectItem={setInspectedItem}
          />

          <ParentPaymentHistoryCard
            ward={activeWard}
            records={wardPayments}
            paymentRecordsAvailable={paymentRecordsAvailable}
            paymentsUnavailableReason={paymentsUnavailableReason}
            onViewReceipt={onViewReceipt}
          />
        </>
      )}

      <ParentFeeItemDrawer
        item={drawerItem}
        ward={activeWard}
        onClose={() => setInspectedItem(null)}
        onSelectPayItem={onSelectPayItem}
        onViewReceipt={onViewReceipt}
      />
    </div>
  );
}
