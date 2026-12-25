"use client";

import { useEffect, useState } from "react";
import type { AttendanceDirectory } from "../_lib/directory";
import {
  attendanceApi,
  buildCsv,
  currentMonthYm,
  downloadCsv,
  todayIstYmd,
  type ChronicAbsenteeItem,
  type StaffAttendanceStatus,
  type StaffDailyRow,
  type StaffMonthlyRow,
} from "../_lib/api";
import {
  AttendanceCard,
  EmptyState,
  InlineBanner,
  StatusBadge,
} from "../_components/AttendanceUI";

type ReportTab = "chronic" | "staff_daily" | "staff_monthly";

const STAFF_STATUSES: ReadonlyArray<{ value: StaffAttendanceStatus; label: string }> = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
  { value: "half_day", label: "Half Day" },
  { value: "on_leave", label: "On Leave" },
];

export function AttendanceReportsConsole({ directory }: { directory: AttendanceDirectory }) {
  const [tab, setTab] = useState<ReportTab>("chronic");
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [thresholdPct, setThresholdPct] = useState(75);
  const [consecutiveDays, setConsecutiveDays] = useState(3);
  const [minDays, setMinDays] = useState(5);
  const [asOf, setAsOf] = useState(todayIstYmd());

  const [staffDate, setStaffDate] = useState(todayIstYmd());
  const [staffMonth, setStaffMonth] = useState(currentMonthYm());

  const [chronicItems, setChronicItems] = useState<ChronicAbsenteeItem[]>([]);
  const [staffDaily, setStaffDaily] = useState<
    Array<StaffDailyRow & { draftStatus: StaffAttendanceStatus; draftRemarks: string }>
  >([]);
  const [staffMonthly, setStaffMonthly] = useState<StaffMonthlyRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [savingStaff, setSavingStaff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (tab === "chronic") {
      if (!directory.isOffice) {
        Promise.resolve().then(() => {
          if (active) setLoading(false);
        });
        return () => {
          active = false;
        };
      }
      attendanceApi
        .getChronicAbsentees({
          academic_session_id: sessionId || undefined,
          threshold_pct: thresholdPct,
          consecutive_days: consecutiveDays,
          min_days: minDays,
          as_of: asOf,
        })
        .then((res) => {
          if (!active) return;
          setChronicItems(res.items ?? []);
          setError(null);
        })
        .catch((e) => {
          if (!active) return;
          setError(e instanceof Error ? e.message : "Failed to load chronic absentees.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else if (tab === "staff_daily") {
      if (!directory.canManageStaffAttendance) {
        Promise.resolve().then(() => {
          if (active) setLoading(false);
        });
        return () => {
          active = false;
        };
      }
      attendanceApi
        .listStaffDaily(staffDate)
        .then((res) => {
          if (!active) return;
          setStaffDaily(
            (res.items ?? []).map((row) => ({
              ...row,
              draftStatus: row.status ?? "present",
              draftRemarks: row.remarks ?? "",
            })),
          );
          setError(null);
        })
        .catch((e) => {
          if (!active) return;
          setError(e instanceof Error ? e.message : "Failed to load staff daily attendance.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      if (!directory.canManageStaffAttendance) {
        Promise.resolve().then(() => {
          if (active) setLoading(false);
        });
        return () => {
          active = false;
        };
      }
      attendanceApi
        .listStaffMonthly(staffMonth)
        .then((res) => {
          if (!active) return;
          setStaffMonthly(res.items ?? []);
          setError(null);
        })
        .catch((e) => {
          if (!active) return;
          setError(e instanceof Error ? e.message : "Failed to load staff monthly summary.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [
    tab,
    sessionId,
    thresholdPct,
    consecutiveDays,
    minDays,
    asOf,
    staffDate,
    staffMonth,
    directory.isOffice,
    directory.canManageStaffAttendance,
  ]);

  async function handleSaveStaffAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (staffDaily.length === 0) return;
    setSavingStaff(true);
    setError(null);
    setNotice(null);
    try {
      const res = await attendanceApi.markStaff({
        attendance_date: staffDate,
        records: staffDaily.map((r) => ({
          staff_id: r.staff_id,
          status: r.draftStatus,
          remarks: r.draftRemarks.trim() || null,
        })),
      });
      setNotice(`Saved staff attendance for ${res.records_upserted} staff members on ${staffDate}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save staff attendance.");
    } finally {
      setSavingStaff(false);
    }
  }

  function exportChronicCsv() {
    const headers = [
      "Admission No",
      "Student",
      "Class",
      "Section",
      "Days Marked",
      "Absent Days",
      "Attendance %",
      "Max Consecutive Absent",
      "Reasons",
    ];
    const rows = chronicItems.map((i) => [
      i.admission_no,
      i.full_name,
      i.class,
      i.section,
      i.days_marked,
      i.absent_days,
      i.attendance_pct ?? "",
      i.max_consecutive_absent,
      i.reasons.join("; "),
    ]);
    downloadCsv(`chronic-absentees-${asOf}.csv`, buildCsv(headers, rows));
  }

  function exportStaffMonthlyCsv() {
    const headers = ["Employee Code", "Staff Name", "Present", "Late", "Half Day", "Absent", "On Leave"];
    const rows = staffMonthly.map((r) => [
      r.employee_code ?? "",
      r.full_name,
      r.present,
      r.late,
      r.half_day,
      r.absent,
      r.on_leave,
    ]);
    downloadCsv(`staff-attendance-${staffMonth}.csv`, buildCsv(headers, rows));
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="att-hero">
        <div className="att-hero-inner">
          <div>
            <div className="att-eyebrow">Compliance · Staff Register · Printable Exports</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Chronic Absentees, Staff Attendance &amp; Registers
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Identify students below CBSE 75% or on consecutive absence streaks, manage daily and
              monthly staff attendance, and export printable or CSV registers.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 att-no-print">
            {directory.isOffice && sessionId ? (
              <a
                href={`/api/v1/mis/attendance-summary?academic_session_id=${encodeURIComponent(sessionId)}&format=csv`}
                className="att-btn att-btn-secondary"
              >
                Download MIS Summary CSV
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => window.print()}
              className="att-btn att-btn-gold"
            >
              🖨 Print Report
            </button>
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 att-no-print">
        <button
          type="button"
          onClick={() => setTab("chronic")}
          className={`att-btn ${tab === "chronic" ? "att-btn-primary" : "att-btn-secondary"}`}
        >
          Chronic Absentees ({chronicItems.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("staff_daily")}
          className={`att-btn ${tab === "staff_daily" ? "att-btn-primary" : "att-btn-secondary"}`}
        >
          Staff Daily Register
        </button>
        <button
          type="button"
          onClick={() => setTab("staff_monthly")}
          className={`att-btn ${tab === "staff_monthly" ? "att-btn-primary" : "att-btn-secondary"}`}
        >
          Staff Monthly Summary
        </button>
      </div>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {/* TAB 1: Chronic Absentees */}
      {tab === "chronic" ? (
        !directory.isOffice ? (
          <InlineBanner
            tone="info"
            message="School-wide chronic absentee reports are restricted to Principal and Office staff."
          />
        ) : (
          <div className="flex flex-col gap-4">
            <AttendanceCard className="p-4 att-no-print">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Academic Session
                  <select
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="att-select"
                  >
                    {directory.sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Threshold % (CBSE 75%)
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={thresholdPct}
                    onChange={(e) => setThresholdPct(Number(e.target.value) || 75)}
                    className="att-input"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Consecutive Absent Days
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={consecutiveDays}
                    onChange={(e) => setConsecutiveDays(Number(e.target.value) || 3)}
                    className="att-input"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Min Marked Days
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={minDays}
                    onChange={(e) => setMinDays(Number(e.target.value) || 5)}
                    className="att-input"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  As Of Date
                  <input
                    type="date"
                    max={todayIstYmd()}
                    value={asOf}
                    onChange={(e) => setAsOf(e.target.value)}
                    className="att-input"
                  />
                </label>
              </div>
            </AttendanceCard>

            <AttendanceCard className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#0f1e3c]">
                    Flagged Students (Below {thresholdPct}% or {consecutiveDays}+ Consecutive Days)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Historical attendance is preserved across transfers for accurate session totals.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={chronicItems.length === 0}
                  onClick={exportChronicCsv}
                  className="att-btn att-btn-secondary py-1.5 text-xs att-no-print"
                >
                  Export CSV
                </button>
              </div>

              {loading ? (
                <p className="py-8 text-center text-sm text-slate-500">Loading flagged students…</p>
              ) : chronicItems.length === 0 ? (
                <EmptyState
                  title="No chronic absentees flagged"
                  description={`No students are below ${thresholdPct}% or at ${consecutiveDays}+ consecutive absent days as of ${asOf}.`}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 pr-4">Student</th>
                        <th className="py-2.5 pr-4">Class / Sec</th>
                        <th className="px-3 py-2.5 text-center">Marked</th>
                        <th className="px-3 py-2.5 text-center">Absent</th>
                        <th className="px-3 py-2.5 text-center">Rate</th>
                        <th className="px-3 py-2.5 text-center">Max Streak</th>
                        <th className="py-2.5 pl-3">Flags</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {chronicItems.map((item) => (
                        <tr key={item.student_id}>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#0f1e3c]">{item.full_name}</div>
                            <div className="text-xs text-slate-500">{item.admission_no}</div>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">
                            {item.class} — {item.section}
                          </td>
                          <td className="px-3 py-3 text-center">{item.days_marked}</td>
                          <td className="px-3 py-3 text-center font-semibold text-rose-700">
                            {item.absent_days}
                          </td>
                          <td className="px-3 py-3 text-center font-bold text-[#0f1e3c]">
                            {item.attendance_pct != null ? `${item.attendance_pct}%` : "—"}
                          </td>
                          <td className="px-3 py-3 text-center">{item.max_consecutive_absent}d</td>
                          <td className="py-3 pl-3">
                            <div className="flex flex-wrap gap-1">
                              {item.reasons.map((r) => (
                                <StatusBadge key={r} tone="rose">
                                  {r.replace(/_/g, " ")}
                                </StatusBadge>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AttendanceCard>
          </div>
        )
      ) : null}

      {/* TAB 2: Staff Daily Register */}
      {tab === "staff_daily" ? (
        !directory.canManageStaffAttendance ? (
          <InlineBanner
            tone="info"
            message="Staff attendance management requires Principal or Admin Staff permissions."
          />
        ) : (
          <form onSubmit={handleSaveStaffAttendance} className="flex flex-col gap-4">
            <AttendanceCard className="p-4 att-no-print">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Staff Attendance Date
                  <input
                    type="date"
                    max={todayIstYmd()}
                    value={staffDate}
                    onChange={(e) => setStaffDate(e.target.value)}
                    className="att-input w-48"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setStaffDaily((prev) =>
                        prev.map((r) => ({ ...r, draftStatus: "present" })),
                      )
                    }
                    className="att-btn att-btn-secondary py-1.5 text-xs"
                  >
                    Mark All Present
                  </button>
                  <button
                    type="submit"
                    disabled={savingStaff || staffDaily.length === 0}
                    className="att-btn att-btn-primary py-1.5 text-xs"
                  >
                    {savingStaff ? "Saving…" : "Save Staff Attendance"}
                  </button>
                </div>
              </div>
            </AttendanceCard>

            <AttendanceCard className="overflow-hidden">
              {loading ? (
                <p className="p-8 text-center text-sm text-slate-500">Loading staff roster…</p>
              ) : staffDaily.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No active staff found"
                    description="Add active staff profiles to record daily staff attendance."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Staff Member</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {staffDaily.map((row) => (
                        <tr key={row.staff_id}>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-[#0f1e3c]">{row.full_name}</div>
                            <div className="text-[11px] text-slate-500">
                              {row.employee_code || "Staff"}
                              {row.staff_category ? ` · ${row.staff_category}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="att-pill-group">
                              {STAFF_STATUSES.map((opt) => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  data-selected={
                                    row.draftStatus === opt.value ? opt.value : undefined
                                  }
                                  onClick={() =>
                                    setStaffDaily((prev) =>
                                      prev.map((r) =>
                                        r.staff_id === row.staff_id
                                          ? { ...r, draftStatus: opt.value }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="att-pill"
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              type="text"
                              maxLength={500}
                              placeholder="Optional remark…"
                              value={row.draftRemarks}
                              onChange={(e) =>
                                setStaffDaily((prev) =>
                                  prev.map((r) =>
                                    r.staff_id === row.staff_id
                                      ? { ...r, draftRemarks: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                              className="att-input min-w-[160px] px-2.5 py-1 text-xs"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AttendanceCard>
          </form>
        )
      ) : null}

      {/* TAB 3: Staff Monthly Summary */}
      {tab === "staff_monthly" ? (
        !directory.canManageStaffAttendance ? (
          <InlineBanner
            tone="info"
            message="Staff monthly attendance summaries require Principal or Admin Staff permissions."
          />
        ) : (
          <AttendanceCard className="p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Month
                <input
                  type="month"
                  value={staffMonth}
                  onChange={(e) => setStaffMonth(e.target.value)}
                  className="att-input w-44"
                />
              </label>
              <button
                type="button"
                disabled={staffMonthly.length === 0}
                onClick={exportStaffMonthlyCsv}
                className="att-btn att-btn-secondary py-1.5 text-xs att-no-print"
              >
                Export Monthly CSV
              </button>
            </div>

            {loading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading monthly summary…</p>
            ) : staffMonthly.length === 0 ? (
              <EmptyState
                title="No staff summary rows"
                description={`No active staff records found for ${staffMonth}.`}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pr-4">Staff Member</th>
                      <th className="px-3 py-2.5 text-center">Present</th>
                      <th className="px-3 py-2.5 text-center">Late</th>
                      <th className="px-3 py-2.5 text-center">Half Day</th>
                      <th className="px-3 py-2.5 text-center">Absent</th>
                      <th className="px-3 py-2.5 text-center">On Leave</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {staffMonthly.map((r) => (
                      <tr key={r.staff_id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#0f1e3c]">{r.full_name}</div>
                          {r.employee_code ? (
                            <div className="text-xs text-slate-500">{r.employee_code}</div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-center font-semibold text-emerald-700">
                          {r.present}
                        </td>
                        <td className="px-3 py-2.5 text-center text-amber-700">{r.late}</td>
                        <td className="px-3 py-2.5 text-center text-purple-700">{r.half_day}</td>
                        <td className="px-3 py-2.5 text-center font-semibold text-rose-700">
                          {r.absent}
                        </td>
                        <td className="px-3 py-2.5 text-center text-sky-700">{r.on_leave}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AttendanceCard>
        )
      ) : null}
    </div>
  );
}
