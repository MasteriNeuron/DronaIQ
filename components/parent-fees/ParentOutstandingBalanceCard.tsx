import { AlertCircle, ArrowRight, CheckCircle2, Info } from "lucide-react";
import styles from "./ClearPay.module.css";
import {
  computeFeeLineBalancePaise,
  formatInrFromPaise,
  formatIstDate,
  resolveEffectiveFeeStatus,
} from "./format";
import type { FeeLineItem, ParentWardSummary } from "./types";

export interface ParentOutstandingBalanceCardProps {
  ward: ParentWardSummary;
  items: readonly FeeLineItem[];
  feeItemsAvailable: boolean;
  feeItemsUnavailableReason?: string | null;
  hasPaymentHandler: boolean;
  initiatingPayment?: boolean;
  onSelectPayNextItem?: (item: FeeLineItem) => void;
}

export function ParentOutstandingBalanceCard({
  ward,
  items,
  feeItemsAvailable,
  feeItemsUnavailableReason,
  hasPaymentHandler,
  initiatingPayment = false,
  onSelectPayNextItem,
}: ParentOutstandingBalanceCardProps) {
  const activeItems = items.filter((item) => item.status !== "void");
  const unpaidItems = activeItems.filter((item) => {
    const status = resolveEffectiveFeeStatus(item);
    return (
      status !== "paid" &&
      status !== "void" &&
      computeFeeLineBalancePaise(item) > 0
    );
  });

  const totalOutstandingPaise = unpaidItems.reduce(
    (sum, item) => sum + computeFeeLineBalancePaise(item),
    0
  );
  const overdueItems = unpaidItems.filter(
    (item) => resolveEffectiveFeeStatus(item) === "overdue"
  );
  const partialItems = unpaidItems.filter(
    (item) => resolveEffectiveFeeStatus(item) === "partial"
  );

  // Earliest due item first (overdue/upcoming unpaid instalment)
  const prioritizedUnpaidItem =
    [...unpaidItems].sort((a, b) => {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    })[0] ?? null;

  const showZeroBalance = feeItemsAvailable && activeItems.length > 0 && unpaidItems.length === 0;
  const hasKnownEmpty = feeItemsAvailable && activeItems.length === 0;

  return (
    <section
      aria-labelledby="clearpay-balance-heading"
      className={`${styles.balanceHero} ${styles.cardEnter} relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-[#1648C7]/20 sm:p-8`}
    >
      <div className="relative grid gap-6 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
              {ward.studentName}
            </span>
            {feeItemsAvailable && overdueItems.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FCE9E5]/60 bg-[#FCE9E5] px-3 py-1 text-xs font-semibold text-[#B91C1C]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {overdueItems.length} overdue item
                  {overdueItems.length === 1 ? "" : "s"}
                </span>
              </span>
            ) : showZeroBalance ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DDF3E9]/60 bg-[#DDF3E9] px-3 py-1 text-xs font-semibold text-[#087F63]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>All fee dues settled</span>
              </span>
            ) : null}
          </div>

          <h2
            id="clearpay-balance-heading"
            className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#DDF1FA]"
          >
            Total Remaining Balance
          </h2>

          {!feeItemsAvailable ? (
            <>
              <p className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Not Loaded
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#EAF4FC]">
                {feeItemsUnavailableReason ||
                  "Itemised school fee invoices are not connected in this view yet, so an outstanding balance is not shown."}
              </p>
            </>
          ) : hasKnownEmpty ? (
            <>
              <p className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                No Fee Records Yet
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#EAF4FC]">
                No fee instalments or invoices have been assigned to {ward.studentName} in
                this view yet.
              </p>
            </>
          ) : (
            <>
              <p className="mt-1.5 text-4xl font-bold tracking-tight text-white tabular-nums sm:text-5xl">
                {formatInrFromPaise(totalOutstandingPaise)}
              </p>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[#EAF4FC]">
                {unpaidItems.length === 0
                  ? `All ${activeItems.length} recorded fee items for ${ward.studentName} are paid in full.`
                  : `Calculated as remaining payable balance across ${unpaidItems.length} unpaid or partial fee item${unpaidItems.length === 1 ? "" : "s"} after concessions, late fees, and prior payments.`}
              </p>
            </>
          )}
        </div>

        {/* Right Frosted Summary & Honest Payment Action */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-white/30 bg-white/85 p-5 text-[#17243D] shadow-sm backdrop-blur-xl">
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="font-medium text-[#64748B]">Due / Partial Items</dt>
                <dd className="mt-0.5 text-base font-bold text-[#17243D] tabular-nums">
                  {feeItemsAvailable ? unpaidItems.length : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#64748B]">Next Due Date</dt>
                <dd className="mt-0.5 text-sm font-bold text-[#17243D]">
                  {feeItemsAvailable
                    ? prioritizedUnpaidItem?.dueDate
                      ? formatIstDate(prioritizedUnpaidItem.dueDate)
                      : "No upcoming dues"
                    : "—"}
                </dd>
              </div>
              {feeItemsAvailable && partialItems.length > 0 ? (
                <div className="col-span-2 rounded-xl border border-[#FFF2DA] bg-[#FFF2DA]/80 px-3 py-2 text-[11px] font-semibold text-[#B45309]">
                  Includes {partialItems.length} partially paid instalment
                  {partialItems.length === 1 ? "" : "s"} showing remaining balance only.
                </div>
              ) : null}
            </dl>

            {prioritizedUnpaidItem ? (
              <div className="mt-4 border-t border-[#E4E8F1] pt-4">
                {hasPaymentHandler && onSelectPayNextItem ? (
                  <button
                    type="button"
                    disabled={initiatingPayment}
                    onClick={() => onSelectPayNextItem(prioritizedUnpaidItem)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1648C7] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#3978EE] disabled:opacity-60"
                  >
                    <span>
                      {initiatingPayment
                        ? "Starting Payment..."
                        : `Pay Next Due (${formatInrFromPaise(
                            computeFeeLineBalancePaise(prioritizedUnpaidItem)
                          )})`}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="flex items-start gap-2 rounded-xl border border-[#E4E8F1] bg-[#F5F7FC] px-3 py-2.5 text-xs font-medium text-[#17243D]">
                    <Info
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E7490]"
                      aria-hidden="true"
                    />
                    <span>Online payment is not available here yet.</span>
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
