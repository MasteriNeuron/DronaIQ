"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildHrCsv,
  computeLeaveDaysInclusive,
  downloadCsv,
  hrApi,
  type LeaveBalanceRecord,
  type LeavePolicyRecord,
  type LeaveRequestRecord,
  type LeaveType,
  type StaffAttendanceRow,
  type StaffMember,
} from "../_lib/api";
import type { HrDirectory } from "../_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, ModalDialog, StatusBadge } from "../_components/HrUI";

type TabId = "attendance" | "requests" | "policies";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.staff)) return obj.staff as T[];
    if (Array.isArray(obj.records)) return obj.records as T[];
  }
  return [];
}

function leaveStatusTone(status: string): "emerald" | "amber" | "rose" | "slate" {
  if (status === "approved") return "emerald";
  if (status === "pending") return "amber";
  if (status === "rejected") return "rose";
  return "slate";
}

function attendanceTone(status: string): "emerald" | "amber" | "rose" | "sky" | "slate" {
  if (status === "present") return "emerald";
  if (status === "late" || status === "half_day") return "amber";
  if (status === "absent") return "rose";
  if (status === "on_leave") return "sky";
  return "slate";
}

export function AttendanceLeaveConsole({ directory }: { directory: HrDirectory }) {
  const [tab, setTab] = useState<TabId>("attendance");
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [selectedDate, setSelectedDate] = useState(directory.todayYmd);
  const [requestStatusFilter, setRequestStatusFilter] = useState("all");

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [attendanceRows, setAttendanceRows] = useState<StaffAttendanceRow[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyRecord[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Review note per request
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Apply Leave Modal
  const [showApplyLeave, setShowApplyLeave] = useState(false);
  const [reqStaffId, setReqStaffId] = useState("");
  const [reqLeaveType, setReqLeaveType] = useState<LeaveType>("cl");
  const [reqStartsOn, setReqStartsOn] = useState(directory.todayYmd);
  const [reqEndsOn, setReqEndsOn] = useState(directory.todayYmd);
  const [reqHalfDay, setReqHalfDay] = useState(false);
  const [reqReason, setReqReason] = useState("");

  // Create Leave Policy Modal
  const [showCreatePolicy, setShowCreatePolicy] = useState(false);
  const [polType, setPolType] = useState<LeaveType>("cl");
  const [polName, setPolName] = useState("Casual Leave");
  const [polQuota, setPolQuota] = useState("12");
  const [polCarry, setPolCarry] = useState("0");
  const [polPaid, setPolPaid] = useState(true);

  // Encash Leave Modal
  const [showEncash, setShowEncash] = useState(false);
  const [encashStaffId, setEncashStaffId] = useState("");
  const [encashType, setEncashType] = useState<LeaveType>("el");
  const [encashDays, setEncashDays] = useState("5");

  useEffect(() => {
    let active = true;
    Promise.all([
      hrApi.listStaff().catch(() => ({ items: [] })),
      hrApi.listStaffAttendance({ date: selectedDate }).catch(() => ({ items: [] })),
      hrApi
        .listLeaveRequests({ academic_session_id: sessionId || undefined })
        .catch(() => ({ items: [] })),
      hrApi.listLeavePolicies(sessionId || undefined).catch(() => ({ items: [] })),
      hrApi
        .listLeaveBalances({ academic_session_id: sessionId || undefined })
        .catch(() => ({ items: [] })),
    ])
      .then(([staffRes, attRes, reqRes, polRes, balRes]) => {
        if (!active) return;
        setStaff(unwrapList<StaffMember>(staffRes));
        setAttendanceRows(unwrapList<StaffAttendanceRow>(attRes));
        setLeaveRequests(unwrapList<LeaveRequestRecord>(reqRes));
        setLeavePolicies(unwrapList<LeavePolicyRecord>(polRes));
        setLeaveBalances(unwrapList<LeaveBalanceRecord>(balRes));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load attendance & leave data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDate, sessionId, refreshTick]);

  const staffMap = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const s of staff) map.set(s.id, s);
    return map;
  }, [staff]);

  const activeStaff = useMemo(() => staff.filter((s) => s.status !== "exited"), [staff]);

  const attendanceByStaff = useMemo(() => {
    const map = new Map<string, StaffAttendanceRow>();
    for (const row of attendanceRows) {
      map.set(row.staff_id, row);
    }
    return map;
  }, [attendanceRows]);

  const kpis = useMemo(() => {
    let present = 0;
    let absent = 0;
    let onLeave = 0;
    for (const row of attendanceRows) {
      if (row.status === "present" || row.status === "late") present += 1;
      else if (row.status === "absent") absent += 1;
      else if (row.status === "on_leave") onLeave += 1;
    }
    const pendingLeaves = leaveRequests.filter((r) => r.status === "pending").length;
    return { present, absent, onLeave, pendingLeaves };
  }, [attendanceRows, leaveRequests]);

  const filteredRequests = useMemo(() => {
    if (requestStatusFilter === "all") return leaveRequests;
    return leaveRequests.filter((r) => r.status === requestStatusFilter);
  }, [leaveRequests, requestStatusFilter]);

  const previewLeaveDays = useMemo(
    () => computeLeaveDaysInclusive(reqStartsOn, reqEndsOn, reqHalfDay),
    [reqStartsOn, reqEndsOn, reqHalfDay],
  );

  async function quickMarkAttendance(staffId: string, status: string) {
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.markStaffAttendance({
        date: selectedDate,
        entries: [{ staff_id: staffId, status }],
      });
      setSuccess(`Marked ${staffMap.get(staffId)?.full_name ?? "staff"} as ${status.replace("_", " ")} on ${selectedDate}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to mark attendance");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecideLeave(id: string, action: "approve" | "reject" | "cancel") {
    setSubmitting(true);
    setError(null);
    try {
      const note = reviewNotes[id]?.trim();
      if (action === "approve") {
        await hrApi.approveLeaveRequest(id, note);
        setSuccess("Leave request approved.");
      } else if (action === "reject") {
        await hrApi.rejectLeaveRequest(id, note);
        setSuccess("Leave request rejected.");
      } else {
        await hrApi.cancelLeaveRequest(id);
        setSuccess("Leave request cancelled.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} leave request`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !reqReason.trim()) {
      setError("Academic session and reason are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createLeaveRequest({
        academic_session_id: sessionId,
        staff_id: reqStaffId || undefined,
        leave_type: reqLeaveType,
        starts_on: reqStartsOn,
        ends_on: reqEndsOn,
        is_half_day: reqHalfDay,
        reason: reqReason.trim(),
      });
      setShowApplyLeave(false);
      setReqReason("");
      setSuccess("Leave application submitted.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit leave request");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !polName.trim()) {
      setError("Academic session and policy name are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createLeavePolicy({
        academic_session_id: sessionId,
        leave_type: polType,
        name: polName.trim(),
        annual_quota: Number(polQuota) || 0,
        max_carry_forward: Number(polCarry) || 0,
        is_paid: polPaid,
      });
      setShowCreatePolicy(false);
      setSuccess("Leave policy saved.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create leave policy");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEncashLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !encashStaffId) {
      setError("Select a staff member and academic session.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.encashLeave({
        staff_id: encashStaffId,
        academic_session_id: sessionId,
        leave_type: encashType,
        days: Number(encashDays) || 1,
      });
      setShowEncash(false);
      setSuccess("Leave encashment recorded.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to encash leave");
    } finally {
      setSubmitting(false);
    }
  }

  function exportAttendanceCsv() {
    const headers = ["Date", "Employee Code", "Full Name", "Department", "Status", "Remarks"];
    const rows = activeStaff.map((s) => {
      const rec = attendanceByStaff.get(s.id);
      return [
        selectedDate,
        s.employee_code,
        s.full_name,
        s.department ?? "",
        rec?.status ?? "unmarked",
        rec?.remarks ?? "",
      ];
    });
    downloadCsv(`staff-attendance-${selectedDate}.csv`, buildHrCsv(headers, rows));
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile label="Present / Late" value={kpis.present} hint={`On ${selectedDate}`} tone="emerald" />
        <KpiTile label="Absent" value={kpis.absent} hint={`On ${selectedDate}`} tone="rose" />
        <KpiTile label="On Leave" value={kpis.onLeave} hint={`On ${selectedDate}`} tone="gold" />
        <KpiTile label="Pending Leave Queue" value={kpis.pendingLeaves} hint="Awaiting approval" tone="amber" />
      </div>

      <HrCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["attendance", "Daily Attendance Register"],
                ["requests", `Leave Applications (${leaveRequests.length})`],
                ["policies", `Policies & Balances (${leavePolicies.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "hr-btn-primary" : "hr-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {directory.sessions.length > 0 ? (
              <select
                className="hr-select w-auto"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                aria-label="Academic Session"
              >
                {directory.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.is_current ? "(Current)" : ""}
                  </option>
                ))}
              </select>
            ) : null}
            {tab === "attendance" ? (
              <>
                <input
                  type="date"
                  className="hr-input w-auto"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
                <button type="button" onClick={exportAttendanceCsv} className="hr-btn-ghost">
                  Export CSV
                </button>
              </>
            ) : null}
            {tab === "requests" ? (
              <button type="button" onClick={() => setShowApplyLeave(true)} className="hr-btn-gold">
                + Apply Leave
              </button>
            ) : null}
            {tab === "policies" && directory.canManageHr ? (
              <>
                <button type="button" onClick={() => setShowEncash(true)} className="hr-btn-ghost">
                  Encash Leave
                </button>
                <button type="button" onClick={() => setShowCreatePolicy(true)} className="hr-btn-gold">
                  + Leave Policy
                </button>
              </>
            ) : null}
          </div>
        </div>
      </HrCard>

      {tab === "attendance" ? (
        <HrCard className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading attendance register...</p>
          ) : activeStaff.length === 0 ? (
            <EmptyState
              title="No active staff found"
              description="Onboard staff in the Employees & Org tab to mark daily attendance."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Status ({selectedDate})</th>
                    {directory.canManageHr ? <th className="text-right">Quick Mark</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {activeStaff.map((s) => {
                    const row = attendanceByStaff.get(s.id);
                    const current = row?.status ?? "unmarked";
                    return (
                      <tr key={s.id}>
                        <td className="font-mono text-xs font-semibold text-[#0f1e3c]">
                          {s.employee_code}
                        </td>
                        <td className="font-semibold text-slate-900">{s.full_name}</td>
                        <td className="text-slate-600">{s.department ?? "—"}</td>
                        <td>
                          <StatusBadge tone={attendanceTone(current)}>
                            {current.replace("_", " ")}
                          </StatusBadge>
                        </td>
                        {directory.canManageHr ? (
                          <td className="text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1">
                              {(["present", "late", "half_day", "on_leave", "absent"] as const).map(
                                (st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => quickMarkAttendance(s.id, st)}
                                    className={`rounded-md border px-2 py-1 text-xs font-semibold transition ${
                                      current === st
                                        ? "border-[#0f1e3c] bg-[#0f1e3c] text-white"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                    }`}
                                  >
                                    {st.replace("_", " ")}
                                  </button>
                                ),
                              )}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "requests" ? (
        <HrCard className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0f1e3c]">Leave Applications & Approval Queue</h2>
            <select
              className="hr-select w-auto"
              value={requestStatusFilter}
              onChange={(e) => setRequestStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          {filteredRequests.length === 0 ? (
            <EmptyState
              title="No leave applications"
              description="No leave requests match this session and status filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Type & Dates</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th className="text-right">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequests.map((req) => {
                    const member = staffMap.get(req.staff_id);
                    const days =
                      req.days_count ??
                      computeLeaveDaysInclusive(req.starts_on, req.ends_on, Boolean(req.is_half_day));
                    return (
                      <tr key={req.id}>
                        <td>
                          <div className="font-semibold text-slate-900">
                            {member ? member.full_name : req.staff_id.slice(0, 8)}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {member?.employee_code ?? ""}
                          </div>
                        </td>
                        <td>
                          <div className="font-semibold uppercase text-[#0f1e3c]">
                            {req.leave_type} · {days} day{days === 1 ? "" : "s"}
                          </div>
                          <div className="text-xs text-slate-500">
                            {req.starts_on} → {req.ends_on}
                            {req.is_half_day ? " (Half Day)" : ""}
                          </div>
                        </td>
                        <td className="max-w-xs text-xs text-slate-700">
                          <p>{req.reason}</p>
                          {req.review_note ? (
                            <p className="mt-1 text-slate-500">Review note: {req.review_note}</p>
                          ) : null}
                        </td>
                        <td>
                          <StatusBadge tone={leaveStatusTone(req.status)}>{req.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          {req.status === "pending" ? (
                            <div className="flex flex-col items-end gap-1.5">
                              {directory.canManageHr || directory.canApprove ? (
                                <input
                                  className="hr-input max-w-[180px] py-1 text-xs"
                                  placeholder="Optional review note"
                                  value={reviewNotes[req.id] ?? ""}
                                  onChange={(e) =>
                                    setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                                  }
                                />
                              ) : null}
                              <div className="inline-flex gap-1.5">
                                {directory.canManageHr || directory.canApprove ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={submitting}
                                      onClick={() => handleDecideLeave(req.id, "approve")}
                                      className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      disabled={submitting}
                                      onClick={() => handleDecideLeave(req.id, "reject")}
                                      className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                                    >
                                      Reject
                                    </button>
                                  </>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDecideLeave(req.id, "cancel")}
                                  className="hr-btn-ghost px-2.5 py-1 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Closed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "policies" ? (
        <div className="space-y-5">
          <HrCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Session Leave Policies</h2>
            {leavePolicies.length === 0 ? (
              <EmptyState
                title="No leave policies defined"
                description="Configure annual quotas for CL, SL, EL, Maternity, Paternity, and LWP."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="hr-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Policy Name</th>
                      <th>Annual Quota</th>
                      <th>Carry Forward Cap</th>
                      <th>Pay Treatment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leavePolicies.map((p) => (
                      <tr key={p.id}>
                        <td className="font-mono text-xs font-bold uppercase text-[#0f1e3c]">
                          {p.leave_type}
                        </td>
                        <td className="font-semibold text-slate-900">{p.name}</td>
                        <td>{p.annual_quota} days</td>
                        <td>{p.max_carry_forward} days</td>
                        <td>
                          <StatusBadge tone={p.is_paid ? "emerald" : "rose"}>
                            {p.is_paid ? "Paid" : "Unpaid (LOP)"}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </HrCard>

          <HrCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Staff Leave Balances</h2>
            {leaveBalances.length === 0 ? (
              <EmptyState
                title="No leave balances found"
                description="Balances appear once leave policies and staff allocations are initialized."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="hr-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Leave Type</th>
                      <th>Allocated</th>
                      <th>Used</th>
                      <th>Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaveBalances.map((b, idx) => {
                      const member = staffMap.get(b.staff_id);
                      const remaining = b.remaining_days ?? b.balance_days ?? 0;
                      return (
                        <tr key={b.id ?? `${b.staff_id}-${b.leave_type}-${idx}`}>
                          <td className="font-semibold text-slate-900">
                            {member ? `${member.full_name} (${member.employee_code})` : b.staff_id.slice(0, 8)}
                          </td>
                          <td className="font-mono text-xs uppercase">{b.leave_type}</td>
                          <td>{b.allocated_days ?? "—"}</td>
                          <td>{b.used_days ?? 0}</td>
                          <td className="font-bold text-[#0f1e3c]">{remaining} days</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </HrCard>
        </div>
      ) : null}

      {/* Apply Leave Modal */}
      <ModalDialog
        open={showApplyLeave}
        title="Submit Leave Application"
        subtitle="Applies against the selected academic session's leave policy."
        onClose={() => setShowApplyLeave(false)}
      >
        <form onSubmit={handleApplyLeave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {directory.canManageHr ? (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Staff Member (leave blank for self)
                </label>
                <select
                  className="hr-select"
                  value={reqStaffId}
                  onChange={(e) => setReqStaffId(e.target.value)}
                >
                  <option value="">Myself (Signed-in user)</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.employee_code})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Type</label>
              <select
                className="hr-select"
                value={reqLeaveType}
                onChange={(e) => setReqLeaveType(e.target.value as LeaveType)}
              >
                <option value="cl">Casual Leave (CL)</option>
                <option value="sl">Sick Leave (SL)</option>
                <option value="el">Earned Leave (EL)</option>
                <option value="maternity">Maternity Leave</option>
                <option value="paternity">Paternity Leave</option>
                <option value="lwp">Leave Without Pay (LWP)</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={reqHalfDay}
                  onChange={(e) => setReqHalfDay(e.target.checked)}
                />
                Half-day leave (same start & end date)
              </label>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Starts On *</label>
              <input
                type="date"
                className="hr-input"
                value={reqStartsOn}
                onChange={(e) => setReqStartsOn(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ends On *</label>
              <input
                type="date"
                className="hr-input"
                value={reqEndsOn}
                onChange={(e) => setReqEndsOn(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold text-[#9c7216]">
                Computed Duration: {previewLeaveDays} day{previewLeaveDays === 1 ? "" : "s"}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Reason *</label>
              <textarea
                className="hr-textarea"
                rows={3}
                placeholder="State reason for leave..."
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowApplyLeave(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Submit Application
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Leave Policy Modal */}
      <ModalDialog
        open={showCreatePolicy}
        title="Add Session Leave Policy"
        subtitle="Defines annual quota and carry-forward rules for the selected academic session."
        onClose={() => setShowCreatePolicy(false)}
      >
        <form onSubmit={handleCreatePolicy} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Type</label>
              <select
                className="hr-select"
                value={polType}
                onChange={(e) => setPolType(e.target.value as LeaveType)}
              >
                <option value="cl">CL — Casual Leave</option>
                <option value="sl">SL — Sick Leave</option>
                <option value="el">EL — Earned Leave</option>
                <option value="maternity">Maternity</option>
                <option value="paternity">Paternity</option>
                <option value="lwp">LWP — Unpaid</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Display Name *</label>
              <input
                className="hr-input"
                value={polName}
                onChange={(e) => setPolName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Annual Quota (days)</label>
              <input
                type="number"
                className="hr-input"
                value={polQuota}
                onChange={(e) => setPolQuota(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Max Carry Forward</label>
              <input
                type="number"
                className="hr-input"
                value={polCarry}
                onChange={(e) => setPolCarry(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={polPaid}
                  onChange={(e) => setPolPaid(e.target.checked)}
                />
                Paid leave (does not deduct LOP during payroll)
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreatePolicy(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Save Policy
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Leave Encashment Modal */}
      <ModalDialog
        open={showEncash}
        title="Leave Encashment"
        subtitle="Converts eligible earned leave days into a payroll encashment adjustment."
        onClose={() => setShowEncash(false)}
      >
        <form onSubmit={handleEncashLeave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Staff Member *</label>
              <select
                className="hr-select"
                value={encashStaffId}
                onChange={(e) => setEncashStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {activeStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Type</label>
              <select
                className="hr-select"
                value={encashType}
                onChange={(e) => setEncashType(e.target.value as LeaveType)}
              >
                <option value="el">Earned Leave (EL)</option>
                <option value="cl">Casual Leave (CL)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Days to Encash *</label>
              <input
                type="number"
                min={1}
                className="hr-input"
                value={encashDays}
                onChange={(e) => setEncashDays(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowEncash(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Encash Leave
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
