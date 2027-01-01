"use client";

import { useEffect, useMemo, useState } from "react";
import {
  attendanceApi,
  buildMonthlyCalendarGrid,
  currentMonthYm,
  type PersonalAttendanceChild,
} from "../_lib/api";
import {
  AttendanceCard,
  EmptyState,
  InlineBanner,
  KpiTile,
  StatusBadge,
} from "../_components/AttendanceUI";

const CAL_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function PersonalAttendanceConsole({ tenantName }: { tenantName: string }) {
  const [scope, setScope] = useState<"parent" | "student">("parent");
  const [month, setMonth] = useState(currentMonthYm());
  const [children, setChildren] = useState<PersonalAttendanceChild[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const req =
      scope === "parent"
        ? attendanceApi.getMyChildrenAttendance(month)
        : attendanceApi.getMyStudentAttendance(month);

    req
      .then((res) => {
        if (!active) return;
        setChildren(res.items ?? []);
        setInfoMessage(null);
      })
      .catch((e) => {
        if (!active) return;
        setChildren([]);
        // The server refuses this view unless the account is a linked guardian (Parent) or a student (Student).
        void e;
        setInfoMessage(
          scope === "parent"
            ? "No children are linked to your account as a guardian. Switch to Student to see your own record, if you have one."
            : "Your account is not linked to a student record, so there is no personal calendar to show.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scope, month]);

  const activeChild = useMemo(
    () => children.find((c) => c.student_id === selectedStudentId) ?? children[0] ?? null,
    [children, selectedStudentId],
  );

  const calendarCells = useMemo(
    () => (activeChild ? buildMonthlyCalendarGrid(month, activeChild.days) : []),
    [activeChild, month],
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="att-hero">
        <div className="att-hero-inner">
          <div>
            <div className="att-eyebrow">Parent &amp; Student Self-Service · Monthly Calendar</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Personal &amp; Family Attendance Calendar
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Verified monthly attendance percentage, visual calendar, arrival times, and school
              remarks for {tenantName}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 att-no-print">
            <select
              aria-label="Attendance perspective"
              value={scope}
              onChange={(e) => setScope(e.target.value as "parent" | "student")}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            >
              <option value="parent" className="text-slate-900">
                My Verified Children
              </option>
              <option value="student" className="text-slate-900">
                My Own Record (Student)
              </option>
            </select>
            <input
              type="month"
              aria-label="Attendance month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            />
          </div>
        </div>
      </header>

      {infoMessage ? <InlineBanner tone="info" message={infoMessage} /> : null}

      {loading ? (
        <AttendanceCard className="p-10 text-center text-sm text-slate-500">
          Loading monthly attendance calendar…
        </AttendanceCard>
      ) : !activeChild ? (
        <EmptyState
          title="No linked student attendance found"
          description="Parent and student attendance calendars display records strictly for verified guardians or student accounts."
        />
      ) : (
        <>
          {children.length > 1 ? (
            <div className="flex flex-wrap gap-2 att-no-print">
              {children.map((c) => (
                <button
                  key={c.student_id}
                  type="button"
                  onClick={() => setSelectedStudentId(c.student_id)}
                  className={`att-btn ${
                    c.student_id === activeChild.student_id
                      ? "att-btn-primary"
                      : "att-btn-secondary"
                  }`}
                >
                  {c.full_name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="att-kpi-grid">
            <KpiTile
              label="Monthly Percentage"
              value={
                activeChild.summary.attendance_pct != null
                  ? `${activeChild.summary.attendance_pct}%`
                  : "—"
              }
              hint={`${activeChild.full_name} · ${month}`}
              tone={
                activeChild.summary.attendance_pct != null &&
                activeChild.summary.attendance_pct < 75
                  ? "rose"
                  : "emerald"
              }
            />
            <KpiTile
              label="Present / Late"
              value={`${activeChild.summary.present} / ${activeChild.summary.late}`}
              hint="Days attended"
              tone="navy"
            />
            <KpiTile
              label="Absent"
              value={activeChild.summary.absent}
              hint={`${activeChild.summary.half_day} half-day`}
              tone="rose"
            />
            <KpiTile
              label="Excused"
              value={activeChild.summary.excused}
              hint="Excluded from denominator"
              tone="gold"
            />
          </div>

          {/* Monthly Calendar */}
          <AttendanceCard className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0f1e3c]">
                {activeChild.full_name} — {month}
              </h2>
              <button
                type="button"
                onClick={() => window.print()}
                className="att-btn att-btn-secondary py-1.5 text-xs att-no-print"
              >
                🖨 Print Calendar
              </button>
            </div>
            <div className="att-cal-grid mb-2 text-center text-xs font-bold uppercase tracking-wider text-slate-500">
              {CAL_HEADERS.map((h) => (
                <div key={h}>{h}</div>
              ))}
            </div>
            <div className="att-cal-grid">
              {calendarCells.map((cell, idx) => (
                <div
                  key={cell.date ?? `empty-${idx}`}
                  className="att-cal-cell"
                  data-empty={cell.date ? "false" : "true"}
                  data-status={cell.record?.status ?? undefined}
                >
                  {cell.dayNumber ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#0f1e3c]">{cell.dayNumber}</span>
                        {cell.record ? (
                          <StatusBadge
                            tone={
                              cell.record.status === "present"
                                ? "emerald"
                                : cell.record.status === "absent"
                                  ? "rose"
                                  : cell.record.status === "late"
                                    ? "amber"
                                    : cell.record.status === "excused"
                                      ? "sky"
                                      : "navy"
                            }
                          >
                            {cell.record.status.replace("_", " ")}
                          </StatusBadge>
                        ) : null}
                      </div>
                      {cell.record?.arrival_time ? (
                        <div className="text-[10px] font-medium text-slate-600">
                          In {cell.record.arrival_time.slice(0, 5)}
                        </div>
                      ) : null}
                      {cell.record?.remarks ? (
                        <div className="truncate text-[10px] text-slate-600" title={cell.record.remarks}>
                          {cell.record.remarks}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          </AttendanceCard>

          {/* Daily Remarks & History Table */}
          <AttendanceCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Daily Attendance Log</h2>
            {activeChild.days.length === 0 ? (
              <p className="text-sm text-slate-500">
                No submitted daily roll-call records exist for {month}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Arrival Time</th>
                      <th className="py-2">School Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeChild.days.map((d) => (
                      <tr key={d.date}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-[#0f1e3c]">
                          {d.date}
                        </td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge
                            tone={
                              d.status === "present"
                                ? "emerald"
                                : d.status === "absent"
                                  ? "rose"
                                  : d.status === "late"
                                    ? "amber"
                                    : d.status === "excused"
                                      ? "sky"
                                      : "navy"
                            }
                          >
                            {d.status.replace("_", " ")}
                          </StatusBadge>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600">
                          {d.arrival_time ? d.arrival_time.slice(0, 5) : "—"}
                        </td>
                        <td className="py-2.5 text-xs text-slate-700">{d.remarks || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AttendanceCard>
        </>
      )}
    </div>
  );
}
