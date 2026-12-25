"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeLeaveDaysInclusive,
  formatInrFromPaise,
  hrApi,
  type EmployeeDocumentRecord,
  type EmploymentEventRecord,
  type LeaveBalanceRecord,
  type LeaveRequestRecord,
  type LeaveType,
  type PayrollSlipRecord,
  type StaffAttendanceRow,
} from "../_lib/api";
import type { HrDirectory } from "../_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, ModalDialog, StatusBadge } from "../_components/HrUI";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.slips)) return obj.slips as T[];
    if (Array.isArray(obj.records)) return obj.records as T[];
  }
  return [];
}

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

export function SelfServiceConsole({ directory }: { directory: HrDirectory }) {
  const [meData, setMeData] = useState<Record<string, unknown> | null>(null);
  const [mySlips, setMySlips] = useState<PayrollSlipRecord[]>([]);
  const [myBalances, setMyBalances] = useState<LeaveBalanceRecord[]>([]);
  const [myRequests, setMyRequests] = useState<LeaveRequestRecord[]>([]);
  const [myAttendance, setMyAttendance] = useState<StaffAttendanceRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Printable Payslip Modal
  const [printingSlip, setPrintingSlip] = useState<PayrollSlipRecord | null>(null);

  // Apply Self Leave Modal
  const [showApplyLeave, setShowApplyLeave] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>("cl");
  const [startsOn, setStartsOn] = useState(directory.todayYmd);
  const [endsOn, setEndsOn] = useState(directory.todayYmd);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [reason, setReason] = useState("");

  const currentYm = `${directory.currentYear}-${String(directory.currentMonth).padStart(2, "0")}`;

  useEffect(() => {
    let active = true;
    Promise.all([
      hrApi.getSelfProfile().catch(() => null),
      hrApi.listMyPayslips().catch(() => ({ items: [] })),
      hrApi
        .listLeaveBalances({ academic_session_id: directory.defaultSessionId || undefined })
        .catch(() => ({ items: [] })),
      hrApi
        .listLeaveRequests({ academic_session_id: directory.defaultSessionId || undefined })
        .catch(() => ({ items: [] })),
      hrApi.listStaffAttendance({ month: currentYm }).catch(() => ({ items: [] })),
    ])
      .then(([meRes, slipsRes, balRes, reqRes, attRes]) => {
        if (!active) return;
        setMeData(meRes);
        setMySlips(unwrapList<PayrollSlipRecord>(slipsRes));
        setMyBalances(unwrapList<LeaveBalanceRecord>(balRes));
        setMyRequests(unwrapList<LeaveRequestRecord>(reqRes));
        setMyAttendance(unwrapList<StaffAttendanceRow>(attRes));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load self-service profile");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [directory.defaultSessionId, currentYm, refreshTick]);

  const staffProfile = useMemo(() => {
    const root = asRecord(meData);
    return asRecord(root.staff ?? root.profile ?? root);
  }, [meData]);

  const hrRecord = useMemo(() => {
    const root = asRecord(meData);
    return asRecord(root.hr_employee ?? root.employee_record);
  }, [meData]);

  const myEvents = useMemo(() => {
    const root = asRecord(meData);
    return Array.isArray(root.events) ? (root.events as EmploymentEventRecord[]) : [];
  }, [meData]);

  const myDocs = useMemo(() => {
    const root = asRecord(meData);
    return Array.isArray(root.documents) ? (root.documents as EmployeeDocumentRecord[]) : [];
  }, [meData]);

  const previewDays = useMemo(
    () => computeLeaveDaysInclusive(startsOn, endsOn, isHalfDay),
    [startsOn, endsOn, isHalfDay],
  );

  async function handleApplySelfLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!directory.defaultSessionId || !reason.trim()) {
      setError("Reason and active academic session are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createLeaveRequest({
        academic_session_id: directory.defaultSessionId,
        leave_type: leaveType,
        starts_on: startsOn,
        ends_on: endsOn,
        is_half_day: isHalfDay,
        reason: reason.trim(),
      });
      setShowApplyLeave(false);
      setReason("");
      setSuccess("Leave request submitted for approval.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit leave request");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelLeave(id: string) {
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.cancelLeaveRequest(id);
      setSuccess("Leave request cancelled.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to cancel leave request");
    } finally {
      setSubmitting(false);
    }
  }

  const totalRemainingLeave = myBalances.reduce(
    (sum, b) => sum + (b.remaining_days ?? b.balance_days ?? 0),
    0,
  );
  const latestSlip = mySlips[0];

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile
          label="Latest Net Salary"
          value={latestSlip ? formatInrFromPaise(latestSlip.net_paise) : "—"}
          hint={
            latestSlip?.pay_month
              ? `${MONTH_NAMES[(latestSlip.pay_month - 1) % 12] ?? latestSlip.pay_month} ${latestSlip.pay_year ?? ""}`
              : "No payslips yet"
          }
          tone="navy"
        />
        <KpiTile
          label="Leave Balance"
          value={`${totalRemainingLeave} days`}
          hint="Combined remaining"
          tone="emerald"
        />
        <KpiTile
          label="Payslips Available"
          value={mySlips.length}
          hint="Printable PDF statements"
          tone="gold"
        />
        <KpiTile
          label="Vault Documents"
          value={myDocs.length}
          hint="Personal HR records"
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Personal Profile Card */}
        <HrCard className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0f1e3c]">My HR Profile</h2>
            <StatusBadge tone="emerald">
              {String(staffProfile.status ?? "active").replace("_", " ")}
            </StatusBadge>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">Loading personal profile...</p>
          ) : !meData ? (
            <EmptyState
              title="Staff profile not linked"
              description="Your login account is not yet linked to a staff record. Contact HR Administration."
            />
          ) : (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Name</dt>
                <dd className="font-semibold text-slate-900">
                  {String(staffProfile.full_name ?? "—")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Employee Code</dt>
                <dd className="font-mono text-xs font-bold text-[#0f1e3c]">
                  {String(staffProfile.employee_code ?? "—")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Designation</dt>
                <dd>{String(staffProfile.designation ?? "—")}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Department</dt>
                <dd>{String(staffProfile.department ?? "—")}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Campus / Type</dt>
                <dd className="capitalize">
                  {String(hrRecord.campus_code ?? "MAIN")} ·{" "}
                  {String(hrRecord.employment_type ?? "permanent")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Joining Date</dt>
                <dd>{String(staffProfile.joining_date ?? "—")}</dd>
              </div>
            </dl>
          )}
        </HrCard>

        {/* My Payslips */}
        <HrCard className="p-5 lg:col-span-2">
          <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">My Payslips</h2>
          {mySlips.length === 0 ? (
            <EmptyState
              title="No payslips available yet"
              description="Approved and locked monthly payslips will appear here for viewing and printing."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Period</th>
                    <th>Gross</th>
                    <th>Deductions</th>
                    <th>Net Pay</th>
                    <th className="text-right">Statement</th>
                  </tr>
                </thead>
                <tbody>
                  {mySlips.map((slip) => (
                    <tr key={slip.id}>
                      <td className="font-semibold text-[#0f1e3c]">
                        {slip.pay_month
                          ? `${MONTH_NAMES[(slip.pay_month - 1) % 12] ?? slip.pay_month} ${slip.pay_year ?? ""}`
                          : slip.id.slice(0, 8)}
                      </td>
                      <td>{formatInrFromPaise(slip.gross_paise)}</td>
                      <td className="text-rose-700">{formatInrFromPaise(slip.total_deductions_paise)}</td>
                      <td className="font-bold text-[#0f1e3c]">{formatInrFromPaise(slip.net_paise)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => setPrintingSlip(slip)}
                          className="hr-btn-primary px-2.5 py-1 text-xs"
                        >
                          View / Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      </div>

      {/* My Leave Balances & Requests */}
      <HrCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#0f1e3c]">My Leave Balances & Applications</h2>
          <button type="button" onClick={() => setShowApplyLeave(true)} className="hr-btn-gold">
            + Apply for Leave
          </button>
        </div>

        {myBalances.length > 0 ? (
          <div className="mb-4 flex flex-wrap gap-2">
            {myBalances.map((b, idx) => (
              <div
                key={b.id ?? `${b.leave_type}-${idx}`}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <span className="font-bold uppercase text-[#0f1e3c]">{b.leave_type}</span>:{" "}
                <span className="font-semibold text-emerald-700">
                  {b.remaining_days ?? b.balance_days ?? 0} remaining
                </span>{" "}
                <span className="text-slate-500">(used {b.used_days ?? 0})</span>
              </div>
            ))}
          </div>
        ) : null}

        {myRequests.length === 0 ? (
          <EmptyState
            title="No leave applications"
            description="Submit a leave request above to track approval status."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {myRequests.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs font-bold uppercase">{r.leave_type}</td>
                    <td className="text-xs">
                      {r.starts_on} → {r.ends_on}
                    </td>
                    <td className="text-xs text-slate-700">{r.reason}</td>
                    <td>
                      <StatusBadge
                        tone={
                          r.status === "approved"
                            ? "emerald"
                            : r.status === "pending"
                              ? "amber"
                              : r.status === "rejected"
                                ? "rose"
                                : "slate"
                        }
                      >
                        {r.status}
                      </StatusBadge>
                    </td>
                    <td className="text-right">
                      {r.status === "pending" ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleCancelLeave(r.id)}
                          className="hr-btn-ghost px-2.5 py-1 text-xs"
                        >
                          Cancel
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </HrCard>

      {/* Attendance History, Service History & Vault Documents */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <HrCard className="p-5">
          <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">
            Recent Attendance ({currentYm})
          </h2>
          {myAttendance.length === 0 ? (
            <EmptyState
              title="No attendance entries this month"
              description="Daily staff attendance records for the current month will appear here."
            />
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {myAttendance.slice(0, 31).map((a, idx) => (
                <div
                  key={a.id ?? `${a.date}-${idx}`}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                >
                  <span className="font-mono font-semibold text-slate-700">{a.date}</span>
                  <StatusBadge
                    tone={
                      a.status === "present"
                        ? "emerald"
                        : a.status === "absent"
                          ? "rose"
                          : "amber"
                    }
                  >
                    {a.status.replace("_", " ")}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </HrCard>

        <HrCard className="p-5">
          <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">
            Service History & Personal Documents
          </h2>
          {myEvents.length === 0 && myDocs.length === 0 ? (
            <EmptyState
              title="No service milestones or documents"
              description="Appointment letters, contracts, and promotions linked by HR will appear here."
            />
          ) : (
            <div className="space-y-3">
              {myEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                >
                  <StatusBadge tone="navy">{String(ev.event_type).replace("_", " ")}</StatusBadge>
                  <span className="font-mono text-slate-500">{ev.effective_date}</span>
                </div>
              ))}
              {myDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{doc.label}</p>
                    <p className="font-mono text-[11px] text-slate-500">{doc.storage_key}</p>
                  </div>
                  <StatusBadge tone="gold">{doc.doc_type.replace("_", " ")}</StatusBadge>
                </div>
              ))}
            </div>
          )}
        </HrCard>
      </div>

      {/* Apply Self Leave Modal */}
      <ModalDialog
        open={showApplyLeave}
        title="Apply for Leave"
        subtitle="Submits your leave request to HR / Principal for approval."
        onClose={() => setShowApplyLeave(false)}
      >
        <form onSubmit={handleApplySelfLeave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Type</label>
              <select
                className="hr-select"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              >
                <option value="cl">Casual Leave (CL)</option>
                <option value="sl">Sick Leave (SL)</option>
                <option value="el">Earned Leave (EL)</option>
                <option value="maternity">Maternity</option>
                <option value="paternity">Paternity</option>
                <option value="lwp">Leave Without Pay (LWP)</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isHalfDay}
                  onChange={(e) => setIsHalfDay(e.target.checked)}
                />
                Half-day leave
              </label>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Starts On *</label>
              <input
                type="date"
                className="hr-input"
                value={startsOn}
                onChange={(e) => setStartsOn(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ends On *</label>
              <input
                type="date"
                className="hr-input"
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold text-[#9c7216]">
                Duration: {previewDays} day{previewDays === 1 ? "" : "s"}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Reason *</label>
              <textarea
                className="hr-textarea"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowApplyLeave(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Submit Request
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Printable Personal Payslip Modal */}
      <ModalDialog
        open={Boolean(printingSlip)}
        title="Personal Salary Payslip"
        subtitle="Print or save as PDF for personal records."
        onClose={() => setPrintingSlip(null)}
      >
        {printingSlip ? (
          <div className="space-y-4">
            <div className="hr-payslip-sheet space-y-4">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#9c7216]">
                    {directory.tenantName}
                  </p>
                  <h3 className="text-lg font-extrabold text-[#0f1e3c]">Salary Statement</h3>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <p className="font-bold text-[#0f1e3c]">
                    {printingSlip.pay_month
                      ? `${MONTH_NAMES[(printingSlip.pay_month - 1) % 12] ?? printingSlip.pay_month} ${printingSlip.pay_year ?? ""}`
                      : "Payroll Cycle"}
                  </p>
                  <p>
                    {String(staffProfile.full_name ?? "Employee")} (
                    {String(staffProfile.employee_code ?? "—")})
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs font-bold uppercase text-slate-500">Gross Earnings</p>
                  <p className="text-base font-bold text-[#0f1e3c]">
                    {formatInrFromPaise(printingSlip.gross_paise)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase text-slate-500">Total Deductions</p>
                  <p className="text-base font-bold text-rose-700">
                    {formatInrFromPaise(printingSlip.total_deductions_paise)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#0f1e3c] px-4 py-3 text-white">
                <span className="text-xs uppercase tracking-wider text-slate-300">Net Credited</span>
                <span className="text-xl font-extrabold">
                  {formatInrFromPaise(printingSlip.net_paise)}
                </span>
              </div>
            </div>
            <div className="hr-no-print flex justify-end gap-2">
              <button type="button" onClick={() => setPrintingSlip(null)} className="hr-btn-ghost">
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="hr-btn-primary">
                Print / Save PDF
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
