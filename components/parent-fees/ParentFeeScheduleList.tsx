import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Info,
} from "lucide-react";
import {
  computeFeeLineBalancePaise,
  formatInrFromPaise,
  formatIstDate,
  resolveEffectiveFeeStatus,
} from "./format";
import type { FeeLineItem, FeeLineStatus, ParentWardSummary } from "./types";

export type FeeScheduleFilter = "all" | "open" | "overdue" | "partial" | "paid";

export interface ParentFeeScheduleListProps {
  ward: ParentWardSummary;
  items: readonly FeeLineItem[];
  feeItemsAvailable: boolean;
  feeItemsUnavailableReason?: string | null;
  statusFilter: FeeScheduleFilter;
  onChangeStatusFilter: (filter: FeeScheduleFilter) => void;
  onInspectItem: (item: FeeLineItem) => void;
}

const FILTER_OPTIONS: Array<{ value: FeeScheduleFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "open", label: "Due" },
  { value: "overdue", label: "Overdue" },
  { value: "partial", label: "Partial" },
  { value: "paid", label: "Paid" },
];

const STATUS_BADGE: Record<
  FeeLineStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Due",
    className: "border-[#3978EE]/35 bg-[#EAF4FC] text-[#0E7490]",
  },
  overdue: {
    label: "Overdue",
    className: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  partial: {
    label: "Partial",
    className: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  paid: {
    label: "Paid",
    className: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  void: {
    label: "Void",
    className: "border-[#E4E8F1] bg-[#F5F7FC] text-[#64748B]",
  },
};

function renderStatusIcon(status: FeeLineStatus) {
  if (status === "paid") {
    return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "overdue") {
    return <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === "partial" || status === "open") {
    return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function ParentFeeScheduleList({
  ward,
  items,
  feeItemsAvailable,
  feeItemsUnavailableReason,
  statusFilter,
  onChangeStatusFilter,
  onInspectItem,
}: ParentFeeScheduleListProps) {
  const enriched = items.map((item) => ({
    item,
    effectiveStatus: resolveEffectiveFeeStatus(item),
    balancePaise: computeFeeLineBalancePaise(item),
  }));

  const filtered =
    statusFilter === "all"
      ? enriched
      : enriched.filter((entry) => entry.effectiveStatus === statusFilter);

  return (
    <section
      aria-labelledby="clearpay-schedule-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-4 border-b border-[#E4E8F1] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#1648C7]">
            Itemised Fee Breakdown
          </p>
          <h2
            id="clearpay-schedule-heading"
            className="mt-1 text-xl font-bold tracking-tight text-[#17243D]"
          >
            Fee Schedule &amp; Instalments
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Detailed fee heads, concessions, late fees, and remaining balance for{" "}
            {ward.studentName}.
          </p>
        </div>

        {/* Status Filter Pills */}
        <div
          role="group"
          aria-label="Filter fee items by status"
          className="flex flex-wrap gap-1.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeStatusFilter(opt.value)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3978EE] ${
                  active
                    ? "border-[#1648C7] bg-[#1648C7] text-white"
                    : "border-[#E4E8F1] bg-[#F5F7FC] text-[#17243D] hover:border-[#3978EE]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {!feeItemsAvailable ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-6 text-center">
          <FileSpreadsheet
            className="mx-auto h-7 w-7 text-[#0E7490]"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-bold text-[#17243D]">
            Itemised fee ledger unavailable
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {feeItemsUnavailableReason ||
              "School fee line items are not connected in this view yet."}
          </p>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-7 text-center">
          <FileSpreadsheet
            className="mx-auto h-7 w-7 text-[#64748B]"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-bold text-[#17243D]">
            No fee records are available for this child yet.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            When instalments or fee invoices are issued for {ward.studentName}, they will
            appear here.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F7FC] p-7 text-center">
          <p className="text-sm font-bold text-[#17243D]">
            No fee items match the &ldquo;
            {FILTER_OPTIONS.find((f) => f.value === statusFilter)?.label}&rdquo; filter.
          </p>
          <button
            type="button"
            onClick={() => onChangeStatusFilter("all")}
            className="mt-3 rounded-full border border-[#E4E8F1] bg-white px-4 py-1.5 text-xs font-semibold text-[#1648C7] transition hover:border-[#3978EE]"
          >
            Clear filter
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="mt-5 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E8F1] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  <th className="pb-3 pr-4">Fee Head / Instalment</th>
                  <th className="pb-3 pr-4">Due Date</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3 pr-4 text-right">Assessed</th>
                  <th className="pb-3 pr-4 text-right">Paid</th>
                  <th className="pb-3 pr-4 text-right">Remaining</th>
                  <th className="pb-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F1]">
                {filtered.map(({ item, effectiveStatus, balancePaise }) => {
                  const badge = STATUS_BADGE[effectiveStatus];
                  const hasAdjustments =
                    (item.concessionPaise ?? 0) > 0 || (item.finePaise ?? 0) > 0;

                  return (
                    <tr
                      key={item.id}
                      className="transition hover:bg-[#F5F7FC]/75"
                    >
                      <td className="py-3.5 pr-4">
                        <p className="font-bold text-[#17243D]">{item.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                          {item.periodLabel ? <span>{item.periodLabel}</span> : null}
                          {item.invoiceNo ? (
                            <span className="font-mono text-[11px]">
                              {item.invoiceNo}
                            </span>
                          ) : null}
                          {hasAdjustments ? (
                            <span className="rounded bg-[#EDEBFF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1648C7]">
                              {(item.concessionPaise ?? 0) > 0 ? "Concession" : ""}
                              {(item.concessionPaise ?? 0) > 0 &&
                              (item.finePaise ?? 0) > 0
                                ? " & Fine"
                                : (item.finePaise ?? 0) > 0
                                  ? "Fine applied"
                                  : ""}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs font-medium text-[#17243D]">
                        {item.dueDate ? formatIstDate(item.dueDate) : "—"}
                      </td>
                      <td className="py-3.5 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          {renderStatusIcon(effectiveStatus)}
                          <span>{badge.label}</span>
                        </span>
                      </td>
                      <td className="py-3.5 pr-4 text-right text-xs font-medium text-[#64748B] tabular-nums">
                        {formatInrFromPaise(item.assessedPaise)}
                      </td>
                      <td className="py-3.5 pr-4 text-right text-xs font-medium text-[#087F63] tabular-nums">
                        {formatInrFromPaise(item.paidPaise)}
                      </td>
                      <td className="py-3.5 pr-4 text-right font-bold text-[#17243D] tabular-nums">
                        {formatInrFromPaise(balancePaise)}
                      </td>
                      <td className="py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectItem(item)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E4E8F1] bg-white px-3 py-1.5 text-xs font-semibold text-[#1648C7] transition hover:border-[#3978EE] hover:bg-[#EAF4FC]"
                        >
                          <span>Breakdown</span>
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards (375px safe, zero horizontal scroll) */}
          <ul className="mt-4 space-y-3 md:hidden">
            {filtered.map(({ item, effectiveStatus, balancePaise }) => {
              const badge = STATUS_BADGE[effectiveStatus];
              return (
                <li key={item.id}>
                  <article className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#17243D]">
                          {item.title}
                        </h3>
                        {item.periodLabel || item.dueDate ? (
                          <p className="mt-0.5 text-xs text-[#64748B]">
                            {[
                              item.periodLabel,
                              item.dueDate ? `Due ${formatIstDate(item.dueDate)}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                      >
                        {renderStatusIcon(effectiveStatus)}
                        <span>{badge.label}</span>
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#F5F7FC] p-3 text-xs">
                      <div>
                        <p className="text-[10px] font-medium text-[#64748B]">Assessed</p>
                        <p className="mt-0.5 font-semibold text-[#17243D] tabular-nums">
                          {formatInrFromPaise(item.assessedPaise)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium text-[#64748B]">Paid</p>
                        <p className="mt-0.5 font-semibold text-[#087F63] tabular-nums">
                          {formatInrFromPaise(item.paidPaise)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-medium text-[#64748B]">Remaining</p>
                        <p className="mt-0.5 font-bold text-[#17243D] tabular-nums">
                          {formatInrFromPaise(balancePaise)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectItem(item)}
                      className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white px-4 py-2 text-xs font-semibold text-[#1648C7] transition hover:bg-[#EAF4FC]"
                    >
                      <span>View Line-Item Breakdown</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </article>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
