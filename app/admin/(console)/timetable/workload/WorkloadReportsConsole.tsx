"use client";

import { useEffect, useMemo, useState } from "react";
import type { TimetableDirectory } from "../_lib/directory";
import {
  WEEKDAYS,
  buildCsv,
  computeRoomUtilization,
  downloadCsv,
  timetableApi,
  weekdayLabel,
  type TeacherWorkloadItem,
  type TimetableSlot,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  KpiTile,
  StatusBadge,
  TimetableCard,
} from "../_components/TimetableUI";

export function WorkloadReportsConsole({ directory }: { directory: TimetableDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [workload, setWorkload] = useState<TeacherWorkloadItem[]>([]);
  const [onlyOverloaded, setOnlyOverloaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const teacherMap = useMemo(
    () => new Map(directory.teachers.map((t) => [t.id, t])),
    [directory.teachers],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s.display_label])),
    [directory.sections],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    Promise.all([
      timetableApi.listSlots({ academic_session_id: sessionId }),
      directory.canManage
        ? timetableApi.getWorkload(sessionId)
        : Promise.resolve({ items: [] as TeacherWorkloadItem[] }),
    ])
      .then(([slotsRes, workloadRes]) => {
        if (!active) return;
        setSlots((slotsRes.items ?? []).filter((s) => s.is_active));
        setWorkload(workloadRes.items ?? []);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load workload analytics.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId, directory.canManage]);

  const filteredWorkload = useMemo(
    () => (onlyOverloaded ? workload.filter((w) => w.is_overloaded) : workload),
    [workload, onlyOverloaded],
  );

  const roomRows = useMemo(() => computeRoomUtilization(slots, 48), [slots]);

  const avgWeeklyLoad = useMemo(() => {
    if (workload.length === 0) return 0;
    const sum = workload.reduce((acc, w) => acc + w.weekly_periods, 0);
    return Math.round((sum / workload.length) * 10) / 10;
  }, [workload]);

  const overloadedCount = useMemo(
    () => workload.filter((w) => w.is_overloaded).length,
    [workload],
  );

  function handleExportMasterCsv() {
    const headers = ["Day", "Period", "Section", "Subject", "Teacher", "Room"];
    const sorted = [...slots].sort(
      (a, b) =>
        a.day_of_week - b.day_of_week ||
        a.period_no - b.period_no ||
        (sectionMap.get(a.section_id) ?? "").localeCompare(sectionMap.get(b.section_id) ?? ""),
    );
    const rows = sorted.map((s) => [
      weekdayLabel(s.day_of_week),
      `P${s.period_no}`,
      sectionMap.get(s.section_id) ?? s.section_id,
      subjectMap.get(s.subject_id) ?? s.subject_id,
      teacherMap.get(s.staff_id)?.full_name ?? s.staff_id,
      s.room_label ?? "",
    ]);
    downloadCsv(`timetable-master-${sessionId.slice(0, 8)}.csv`, buildCsv(headers, rows));
  }

  function handleExportWorkloadCsv() {
    const headers = [
      "Teacher",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Max Daily",
      "Weekly Total",
      "Status",
      "Alerts",
    ];
    const rows = workload.map((w) => [
      teacherMap.get(w.staff_id)?.full_name ?? w.staff_id,
      w.daily_periods[1] ?? 0,
      w.daily_periods[2] ?? 0,
      w.daily_periods[3] ?? 0,
      w.daily_periods[4] ?? 0,
      w.daily_periods[5] ?? 0,
      w.daily_periods[6] ?? 0,
      w.max_daily_periods,
      w.weekly_periods,
      w.is_overloaded ? "Overloaded" : "Balanced",
      w.overload_reasons.join("; "),
    ]);
    downloadCsv(`teacher-workload-${sessionId.slice(0, 8)}.csv`, buildCsv(headers, rows));
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <header className="tt-hero">
        <div className="tt-hero-inner">
          <div>
            <div className="tt-eyebrow">Workload Analytics · Room Utilization · Print &amp; Export</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Workload &amp; Printable Timetable Reports
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Monitor daily and weekly teacher load distribution, classroom occupancy across the
              week, and export print-ready or CSV master timetables.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 tt-no-print">
            <select
              aria-label="Academic session"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            >
              {directory.sessions.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportMasterCsv}
              disabled={slots.length === 0}
              className="tt-btn tt-btn-secondary"
            >
              Export Master CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="tt-btn tt-btn-gold"
            >
              🖨 Print Report
            </button>
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}

      {/* KPI Strip */}
      <div className="tt-kpi-grid">
        <KpiTile
          label="Scheduled Teachers"
          value={loading ? "…" : workload.length}
          hint={`Average ${avgWeeklyLoad} periods / week`}
          tone="navy"
        />
        <KpiTile
          label="Overloaded Teachers"
          value={loading ? "…" : overloadedCount}
          hint="Exceeding daily or weekly thresholds"
          tone={overloadedCount > 0 ? "rose" : "emerald"}
        />
        <KpiTile
          label="Active Rooms Tracked"
          value={loading ? "…" : roomRows.length}
          hint="Derived from active room assignments"
          tone="gold"
        />
        <KpiTile
          label="Total Weekly Periods"
          value={loading ? "…" : slots.length}
          hint="Active class slots in session"
          tone="navy"
        />
      </div>

      {/* Teacher Workload Table */}
      <TimetableCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0f1e3c]">Teacher Workload Matrix</h2>
            <p className="text-xs text-slate-500">
              Live period counts per weekday from M7 workload engine.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 tt-no-print">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={onlyOverloaded}
                onChange={(e) => setOnlyOverloaded(e.target.checked)}
              />
              Show overloaded only
            </label>
            {directory.canManage && workload.length > 0 ? (
              <button
                type="button"
                onClick={handleExportWorkloadCsv}
                className="tt-btn tt-btn-secondary py-1.5 text-xs"
              >
                Export Workload CSV
              </button>
            ) : null}
          </div>
        </div>

        {!directory.canManage ? (
          <InlineBanner
            tone="info"
            message="School-wide teacher workload reports require timetable management permissions."
          />
        ) : loading ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading workload data…</div>
        ) : filteredWorkload.length === 0 ? (
          <EmptyState
            title="No teacher workload records"
            description={
              onlyOverloaded
                ? "Great news — no teachers are currently overloaded."
                : "Assign slots in the Timetable Builder to populate workload metrics."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-4">Teacher</th>
                  {WEEKDAYS.map((w) => (
                    <th key={w.day} className="px-2 py-2.5 text-center">
                      {w.short}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-center">Max/Day</th>
                  <th className="px-3 py-2.5 text-center">Weekly</th>
                  <th className="py-2.5 pl-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredWorkload.map((w) => {
                  const teacher = teacherMap.get(w.staff_id);
                  return (
                    <tr key={w.staff_id}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#0f1e3c]">
                          {teacher?.full_name ?? w.staff_id}
                        </div>
                        {teacher?.designation ? (
                          <div className="text-xs text-slate-500">{teacher.designation}</div>
                        ) : null}
                      </td>
                      {WEEKDAYS.map((d) => {
                        const count = w.daily_periods[d.day] ?? 0;
                        const heat =
                          count >= 7
                            ? "bg-rose-100 text-rose-800 font-bold"
                            : count >= 5
                              ? "bg-amber-100 text-amber-900 font-semibold"
                              : count > 0
                                ? "bg-slate-100 text-slate-800"
                                : "text-slate-400";
                        return (
                          <td key={d.day} className="px-2 py-3 text-center">
                            <span
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs ${heat}`}
                            >
                              {count}
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-3 py-3 text-center font-semibold text-slate-700">
                        {w.max_daily_periods}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-[#0f1e3c]">
                        {w.weekly_periods}
                      </td>
                      <td className="py-3 pl-3">
                        <StatusBadge tone={w.is_overloaded ? "rose" : "emerald"}>
                          {w.is_overloaded ? "Overloaded" : "Balanced"}
                        </StatusBadge>
                        {w.overload_reasons.length > 0 ? (
                          <div className="mt-1 text-[11px] text-rose-700">
                            {w.overload_reasons.join(" · ")}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </TimetableCard>

      {/* Classroom Utilization Matrix */}
      <TimetableCard className="p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold text-[#0f1e3c]">Classroom &amp; Lab Utilization</h2>
          <p className="text-xs text-slate-500">
            Occupancy across 48 standard weekly periods (6 days × 8 periods) derived from active
            room labels.
          </p>
        </div>

        {roomRows.length === 0 ? (
          <EmptyState
            title="No room labels assigned"
            description="Add room or lab labels to slots in the Timetable Builder to track classroom utilization."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-4">Room / Lab</th>
                  <th className="px-3 py-2.5 text-center">Weekly Periods</th>
                  <th className="px-3 py-2.5 text-center">Sections Hosted</th>
                  <th className="py-2.5 pl-3">Utilization</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roomRows.map((room) => (
                  <tr key={room.room_label}>
                    <td className="py-3 pr-4 font-semibold text-[#0f1e3c]">{room.room_label}</td>
                    <td className="px-3 py-3 text-center font-medium text-slate-700">
                      {room.total_periods}
                    </td>
                    <td className="px-3 py-3 text-center text-slate-600">{room.unique_sections}</td>
                    <td className="py-3 pl-3">
                      <div className="flex items-center gap-2.5">
                        <progress
                          className="h-2 w-32 overflow-hidden rounded-full accent-[#0f1e3c]"
                          value={room.utilization_pct}
                          max={100}
                          aria-label={`${room.room_label} utilization ${room.utilization_pct}%`}
                        />
                        <span className="text-xs font-semibold text-slate-700">
                          {room.utilization_pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TimetableCard>
    </div>
  );
}
