"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  formatInrFromPaise,
  hrApi,
  type LeaveRequestRecord,
  type PayrollRunRecord,
  type ReimbursementRecord,
  type StaffLoanRecord,
  type StaffMember,
} from "./_lib/api";
import type { HrDirectory } from "./_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, StatusBadge } from "./_components/HrUI";

function asList<T>(val: { items?: T[]; staff?: T[] } | T[] | null | undefined): T[] {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  return val.items ?? val.staff ?? [];
}

export function HrOverviewConsole({ directory }: { directory: HrDirectory }) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunRecord[]>([]);
  const [loans, setLoans] = useState<StaffLoanRecord[]>([]);
  const [reimbursements, setReimbursements] = useState<ReimbursementRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: "error" | "info"; message: string } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [stRes, lvRes, prRes, lnRes, rbRes] = await Promise.allSettled([
          hrApi.listStaff(),
          hrApi.listLeaveRequests(),
          hrApi.listPayrollRuns(),
          hrApi.listLoans(),
          hrApi.listReimbursements(),
        ]);

        if (!active) return;

        if (stRes.status === "fulfilled") setStaff(asList(stRes.value));
        if (lvRes.status === "fulfilled") setLeaveRequests(asList(lvRes.value));
        if (prRes.status === "fulfilled") setPayrollRuns(asList(prRes.value));
        if (lnRes.status === "fulfilled") setLoans(asList(lnRes.value));
        if (rbRes.status === "fulfilled") setReimbursements(asList(rbRes.value));
      } catch (err) {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load HR overview.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const activeStaff = staff.filter((s) => s.status === "active");
  const onLeaveStaff = staff.filter((s) => s.status === "on_leave");
  const pendingLeaves = leaveRequests.filter((r) => r.status === "pending");
  const pendingLoans = loans.filter((l) => l.status === "pending" || l.status === "requested");
  const pendingClaims = reimbursements.filter(
    (r) => r.status === "pending" || r.status === "submitted",
  );
  const latestRun = payrollRuns[0];

  const deptCounts = new Map<string, number>();
  for (const s of activeStaff) {
    const dept = s.department?.trim() || "Unassigned";
    deptCounts.set(dept, (deptCounts.get(dept) ?? 0) + 1);
  }
  const topDepts = Array.from(deptCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <div className="space-y-5">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0f1e3c]">Workforce & Payroll Pulse</h2>
          <p className="text-xs text-slate-500">
            Live headcount, leave approvals, and monthly payroll status across {directory.tenantName}.
          </p>
        </div>
        <button
          type="button"
          className="hr-btn-ghost"
          disabled={loading}
          onClick={() => setReloadTick((t) => t + 1)}
        >
          {loading ? "Refreshing..." : "Refresh Overview"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiTile
          label="Active Workforce"
          value={activeStaff.length}
          hint={`${staff.length} total staff records`}
          tone="navy"
        />
        <KpiTile
          label="Teaching Faculty"
          value={activeStaff.filter((s) => s.staff_category === "teaching").length}
          hint={`${activeStaff.filter((s) => s.staff_category !== "teaching").length} admin & support`}
          tone="gold"
        />
        <KpiTile
          label="On Leave Today"
          value={onLeaveStaff.length}
          hint={`${pendingLeaves.length} pending leave requests`}
          tone="amber"
        />
        <KpiTile
          label="Latest Net Payroll"
          value={latestRun?.total_net_paise ? formatInrFromPaise(latestRun.total_net_paise) : "—"}
          hint={
            latestRun
              ? `${latestRun.pay_month}/${latestRun.pay_year} · ${latestRun.status}`
              : "No payroll run yet"
          }
          tone="emerald"
        />
        <KpiTile
          label="Pending HR Approvals"
          value={pendingLeaves.length + pendingLoans.length + pendingClaims.length}
          hint="Leaves, loans & claims"
          tone={pendingLeaves.length + pendingLoans.length + pendingClaims.length > 0 ? "rose" : "emerald"}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <HrCard className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0f1e3c]">Department Headcount Breakdown</h3>
              <p className="text-xs text-slate-500">
                Active employees grouped by department assignment.
              </p>
            </div>
            <Link href="/admin/hr/employees" className="hr-btn-ghost text-xs">
              Open Directory →
            </Link>
          </div>

          {topDepts.length === 0 ? (
            <EmptyState
              title="No Staff Records Yet"
              description="Onboard teachers, administrative staff, and support personnel in the Directory to populate workforce analytics."
              action={
                <Link href="/admin/hr/employees" className="hr-btn-primary">
                  Go to Staff Directory →
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {topDepts.map(([dept, count]) => {
                const pct = activeStaff.length > 0 ? Math.round((count / activeStaff.length) * 100) : 0;
                return (
                  <div key={dept} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0f1e3c]">{dept}</span>
                      <span className="font-mono text-slate-600">
                        {count} staff ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#0f1e3c]"
                        style={{ width: `${Math.max(pct, 4)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </HrCard>

        <HrCard className="space-y-4 p-5">
          <div>
            <h3 className="text-base font-bold text-[#0f1e3c]">Approval Queues</h3>
            <p className="text-xs text-slate-500">
              Items awaiting Principal / HR / Finance maker-checker review.
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Leave Applications</span>
              <StatusBadge tone={pendingLeaves.length > 0 ? "amber" : "emerald"}>
                {pendingLeaves.length}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Loan / Advance Requests</span>
              <StatusBadge tone={pendingLoans.length > 0 ? "amber" : "slate"}>
                {pendingLoans.length}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Expense Reimbursements</span>
              <StatusBadge tone={pendingClaims.length > 0 ? "amber" : "slate"}>
                {pendingClaims.length}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Payroll Runs Pending Approval</span>
              <StatusBadge
                tone={
                  payrollRuns.some((r) => r.status === "pending_approval") ? "rose" : "emerald"
                }
              >
                {payrollRuns.filter((r) => r.status === "pending_approval").length}
              </StatusBadge>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/admin/hr/attendance-leave" className="hr-btn-primary flex-1 text-center">
              Leave Queue
            </Link>
            <Link href="/admin/hr/payroll" className="hr-btn-gold flex-1 text-center">
              Run Payroll
            </Link>
          </div>
        </HrCard>
      </div>
    </div>
  );
}
