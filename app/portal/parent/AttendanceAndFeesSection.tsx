import { CalendarCheck2, IndianRupee } from "lucide-react";
import { StatCard } from "@/components/portal/StatCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import {
  formatInrCompactFromPaise,
  formatInrFromPaise,
  formatIstDate,
  formatPct,
} from "@/lib/portal/format";
import type {
  ChildMonthlyAttendance,
  ParentChildOverview,
  ParentPaymentOrderItem,
} from "./types";

export interface AttendanceAndFeesSectionProps {
  selectedChild: ParentChildOverview;
  monthlyAttendance: ChildMonthlyAttendance | null;
  attendanceUnavailableReason: string | null;
  childPayments: readonly ParentPaymentOrderItem[];
  paymentsUnavailableReason: string | null;
}

const ATTENDANCE_BADGE: Record<string, { label: string; variant: StatusBadgeVariant }> = {
  present: { label: "Present", variant: "success" },
  late: { label: "Late", variant: "warning" },
  half_day: { label: "Half day", variant: "warning" },
  absent: { label: "Absent", variant: "danger" },
  excused: { label: "Excused", variant: "info" },
};

export function AttendanceAndFeesSection({
  selectedChild,
  monthlyAttendance,
  attendanceUnavailableReason,
  childPayments,
  paymentsUnavailableReason,
}: AttendanceAndFeesSectionProps) {
  const latestAtt = selectedChild.latest_attendance;
  const latestAttMeta = latestAtt
    ? ATTENDANCE_BADGE[latestAtt.status] ?? { label: latestAtt.status, variant: "neutral" as const }
    : null;

  const pct = monthlyAttendance?.summary.attendance_pct ?? null;
  const presentPlusLate = monthlyAttendance
    ? monthlyAttendance.summary.present + monthlyAttendance.summary.late
    : null;

  const capturedOrders = childPayments.filter((o) => o.status === "captured");
  const openOrders = childPayments.filter(
    (o) => o.status === "created" || o.status === "pending" || o.status === "authorized",
  );

  const totalPaidPaise = capturedOrders.reduce((sum, o) => sum + o.amount_paise, 0);
  const openOrderPaise = openOrders.reduce((sum, o) => sum + o.amount_paise, 0);

  return (
    <section
      id="attendance-fees"
      aria-label="Attendance and fee overview"
      className="grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      {/* Attendance Card */}
      <div className="rounded-[20px] border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#1648C7]">
              <CalendarCheck2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-sans text-base font-semibold text-[#17243D]">
                Attendance Overview
              </h2>
              <p className="text-xs text-[#64748B]">
                Daily roll-call and monthly attendance record
              </p>
            </div>
          </div>

          {latestAttMeta ? (
            <StatusBadge variant={latestAttMeta.variant}>
              Latest: {latestAttMeta.label}
            </StatusBadge>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <StatCard
            label={
              monthlyAttendance
                ? `Attendance (${monthlyAttendance.month})`
                : "Monthly Attendance"
            }
            value={pct !== null ? formatPct(pct) : "—"}
            accent={pct === null ? "navy" : pct >= 75 ? "green" : "amber"}
            status={
              pct === null
                ? undefined
                : pct >= 75
                  ? { label: "Regular", variant: "success" }
                  : { label: "Below 75%", variant: "warning" }
            }
            subtitle={
              attendanceUnavailableReason
                ? attendanceUnavailableReason
                : monthlyAttendance && presentPlusLate !== null
                  ? `${presentPlusLate} present · ${monthlyAttendance.summary.absent} absent`
                  : "No daily roll-call recorded this month"
            }
            className="rounded-xl border-[#E4E8F1]"
          />

          <div className="flex flex-col justify-between rounded-xl border border-[#E4E8F1] bg-[#F5F6FA]/70 p-4">
            <p className="text-xs font-semibold text-[#64748B]">Latest Marked Day</p>
            {latestAtt && latestAttMeta ? (
              <div className="mt-2 space-y-1">
                <p className="font-sans text-lg font-bold text-[#17243D]">
                  {formatIstDate(latestAtt.date)}
                </p>
                <p className="text-xs text-[#64748B]">
                  Recorded as <span className="font-semibold text-[#17243D]">{latestAttMeta.label}</span>
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#64748B]">No submitted roll-call yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* Fee & Payment Overview Card */}
      <div className="rounded-[20px] border border-[#E4E8F1] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#1648C7]">
              <IndianRupee className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-sans text-base font-semibold text-[#17243D]">
                Fees &amp; Online Payments
              </h2>
              <p className="text-xs text-[#64748B]">
                Captured and pending gateway orders for {selectedChild.full_name}
              </p>
            </div>
          </div>

          {openOrders.length > 0 ? (
            <StatusBadge variant="warning">
              {openOrders.length} pending order{openOrders.length === 1 ? "" : "s"}
            </StatusBadge>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <StatCard
            label="Online Fee Paid"
            value={
              paymentsUnavailableReason
                ? "—"
                : formatInrCompactFromPaise(totalPaidPaise)
            }
            valueTitle={
              paymentsUnavailableReason ? undefined : formatInrFromPaise(totalPaidPaise)
            }
            accent="navy"
            status={
              capturedOrders.length > 0
                ? { label: `${capturedOrders.length} captured`, variant: "success" }
                : undefined
            }
            subtitle={
              paymentsUnavailableReason
                ? paymentsUnavailableReason
                : capturedOrders.length > 0
                  ? `Exact: ${formatInrFromPaise(totalPaidPaise)}`
                  : "No captured online payments recorded"
            }
            className="rounded-xl border-[#E4E8F1]"
          />

          <StatCard
            label="Open Gateway Orders"
            value={
              paymentsUnavailableReason
                ? "—"
                : formatInrCompactFromPaise(openOrderPaise)
            }
            valueTitle={
              paymentsUnavailableReason ? undefined : formatInrFromPaise(openOrderPaise)
            }
            accent={openOrderPaise > 0 ? "amber" : "navy"}
            subtitle={
              openOrders.length > 0
                ? `${openOrders.length} payment order${openOrders.length === 1 ? "" : "s"} awaiting capture`
                : "Itemized invoice dues require the school fee ledger endpoint"
            }
            className="rounded-xl border-[#E4E8F1]"
          />
        </div>
      </div>
    </section>
  );
}
