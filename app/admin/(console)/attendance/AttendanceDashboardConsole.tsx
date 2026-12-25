"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AttendanceDirectory } from "./_lib/directory";
import {
  attendanceApi,
  todayIstYmd,
  type AttendancePulseResponse,
  type MisAttendanceSummaryResponse,
} from "./_lib/api";
import {
  AttendanceCard,
  EmptyState,
  InlineBanner,
  KpiTile,
  StatusBadge,
} from "./_components/AttendanceUI";

export function AttendanceDashboardConsole({ directory }: { directory: AttendanceDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [date, setDate] = useState(todayIstYmd());
  const [lowPct, setLowPct] = useState(85);
  const [biometricCutoff, setBiometricCutoff] = useState("09:15");

  const [pulse, setPulse] = useState<AttendancePulseResponse | null>(null);
  const [misSummary, setMisSummary] = useState<MisAttendanceSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!directory.isOffice) {
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    Promise.all([
      attendanceApi.getPulse(date, lowPct),
      sessionId
        ? attendanceApi.getMisSummary({ academic_session_id: sessionId }).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([pulseRes, misRes]) => {
        if (!active) return;
        setPulse(pulseRes);
        setMisSummary(misRes);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load attendance pulse.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, lowPct, sessionId, directory.isOffice]);

  async function handleReconcileBiometric() {
    setReconciling(true);
    setError(null);
    setNotice(null);
    try {
      await attendanceApi.reconcileBiometric({ date, cutoff: biometricCutoff });
      setNotice(
        `Biometric punches reconciled for ${date} (late cutoff ${biometricCutoff}). Manual marks were preserved.`,
      );
      const updated = await attendanceApi.getPulse(date, lowPct);
      setPulse(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Biometric reconciliation failed.");
    } finally {
      setReconciling(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <header className="att-hero">
        <div className="att-hero-inner">
          <div>
            <div className="att-eyebrow">M8 · Attendance Command Centre</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Daily Attendance Pulse &amp; Oversight
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Monitor real-time section roll-call completion, low-attendance alerts, class-wise
              trends, and biometric reconciliation across {directory.tenantName}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 att-no-print">
            <input
              type="date"
              aria-label="Attendance date"
              value={date}
              max={todayIstYmd()}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            />
            <Link href="/admin/attendance/roll-call" className="att-btn att-btn-gold">
              Open Fast Roll-Call →
            </Link>
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {!directory.isOffice ? (
        <AttendanceCard className="p-6">
          <h2 className="text-base font-bold text-[#0f1e3c]">Teacher Roll-Call Workspace</h2>
          <p className="mt-1 text-sm text-slate-600">
            School-wide morning pulse is restricted to Principal and Office administrators. You have{" "}
            <strong>{directory.sections.length}</strong> assigned section
            {directory.sections.length === 1 ? "" : "s"} ready for daily or period-wise roll-call.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/admin/attendance/roll-call" className="att-btn att-btn-primary">
              Mark My Assigned Classes →
            </Link>
          </div>
        </AttendanceCard>
      ) : (
        <>
          {/* KPI Row */}
          <div className="att-kpi-grid">
            <KpiTile
              label="Daily Attendance"
              value={
                loading
                  ? "…"
                  : pulse?.overall_attendance_pct != null
                    ? `${pulse.overall_attendance_pct}%`
                    : "—"
              }
              hint={`Marked sections on ${date}`}
              tone={
                pulse?.overall_attendance_pct != null && pulse.overall_attendance_pct < lowPct
                  ? "amber"
                  : "emerald"
              }
            />
            <KpiTile
              label="Sections Submitted"
              value={loading ? "…" : `${pulse?.marked_sections ?? 0} / ${pulse?.total_sections ?? 0}`}
              hint={`${pulse?.unmarked_sections.length ?? 0} pending roll-call`}
              tone={pulse && pulse.unmarked_sections.length > 0 ? "amber" : "navy"}
            />
            <KpiTile
              label="Absent / Late Today"
              value={loading ? "…" : `${pulse?.total_absent ?? 0} / ${pulse?.total_late ?? 0}`}
              hint="Across submitted sections"
              tone="rose"
            />
            <KpiTile
              label="Session Average (MIS)"
              value={
                loading
                  ? "…"
                  : misSummary?.school_attendance_pct != null
                    ? `${misSummary.school_attendance_pct}%`
                    : "—"
              }
              hint={`${misSummary?.chronic_absentees ?? 0} chronic absentees flagged`}
              tone="gold"
            />
          </div>

          {/* Controls & Biometric Reconcile Bar */}
          <AttendanceCard className="p-4 att-no-print">
            <div className="grid gap-3 md:grid-cols-4">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Academic Session
                <select
                  value={sessionId}
                  onChange={(e) => setSessionId(e.target.value)}
                  className="att-select"
                >
                  {directory.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.is_current ? "(Current)" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Low-Attendance Alert Line (%)
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={lowPct}
                  onChange={(e) => setLowPct(Number(e.target.value) || 85)}
                  className="att-input"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Biometric Late Cutoff (HH:MM)
                <input
                  type="time"
                  value={biometricCutoff}
                  onChange={(e) => setBiometricCutoff(e.target.value)}
                  className="att-input"
                />
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={() => void handleReconcileBiometric()}
                  className="att-btn att-btn-secondary w-full"
                >
                  {reconciling ? "Reconciling…" : "Reconcile Biometric Punches"}
                </button>
              </div>
            </div>
          </AttendanceCard>

          {/* Two-Column Pulse Details */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Unmarked Sections */}
            <AttendanceCard className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#0f1e3c]">Unmarked Sections ({date})</h2>
                  <p className="text-xs text-slate-500">
                    Sections that have not yet submitted daily roll-call.
                  </p>
                </div>
                <StatusBadge tone={pulse && pulse.unmarked_sections.length > 0 ? "amber" : "emerald"}>
                  {pulse?.unmarked_sections.length ?? 0} pending
                </StatusBadge>
              </div>
              {loading ? (
                <p className="py-6 text-center text-sm text-slate-500">Loading pulse…</p>
              ) : !pulse || pulse.unmarked_sections.length === 0 ? (
                <EmptyState
                  title="All sections marked"
                  description={`Every enrolled section has submitted daily attendance for ${date}.`}
                />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {pulse.unmarked_sections.map((sec) => (
                    <li
                      key={sec.section_id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-semibold text-[#0f1e3c]">{sec.label}</span>
                        <span className="ml-2 text-xs text-slate-500">
                          {sec.enrolled} students
                        </span>
                      </div>
                      <Link
                        href={`/admin/attendance/roll-call?section=${encodeURIComponent(sec.section_id)}&date=${encodeURIComponent(date)}`}
                        className="text-xs font-semibold text-[#9c7216] hover:underline"
                      >
                        Mark Now →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </AttendanceCard>

            {/* Low Attendance Sections */}
            <AttendanceCard className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#0f1e3c]">
                    Below {lowPct}% Attendance Alert
                  </h2>
                  <p className="text-xs text-slate-500">
                    Submitted sections falling below the daily threshold.
                  </p>
                </div>
                <StatusBadge
                  tone={pulse && pulse.low_attendance_sections.length > 0 ? "rose" : "emerald"}
                >
                  {pulse?.low_attendance_sections.length ?? 0} flagged
                </StatusBadge>
              </div>
              {loading ? (
                <p className="py-6 text-center text-sm text-slate-500">Loading alerts…</p>
              ) : !pulse || pulse.low_attendance_sections.length === 0 ? (
                <EmptyState
                  title="No low-attendance alerts"
                  description={`All marked sections are at or above ${lowPct}% on ${date}.`}
                />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {pulse.low_attendance_sections.map((sec) => (
                    <li
                      key={sec.section_id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-semibold text-[#0f1e3c]">{sec.label}</span>
                        <span className="ml-2 text-xs text-slate-500">
                          {sec.enrolled} students
                        </span>
                      </div>
                      <StatusBadge tone="rose">{sec.attendance_pct}%</StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </AttendanceCard>
          </div>

          {/* Class-wise Session Attendance Summary (MIS) */}
          {misSummary?.by_class && misSummary.by_class.length > 0 ? (
            <AttendanceCard className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#0f1e3c]">
                    Class-wise Session Attendance
                  </h2>
                  <p className="text-xs text-slate-500">
                    Cumulative session percentages from MIS attendance summary.
                  </p>
                </div>
                <Link
                  href="/admin/attendance/reports"
                  className="text-xs font-semibold text-[#9c7216] hover:underline"
                >
                  Open Chronic &amp; Printable Reports →
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {misSummary.by_class.map((row) => (
                  <div
                    key={row.class}
                    className="rounded-xl border border-slate-200 bg-white/85 p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#0f1e3c]">{row.class}</span>
                      <StatusBadge
                        tone={
                          row.attendance_pct == null
                            ? "slate"
                            : row.attendance_pct >= 85
                              ? "emerald"
                              : row.attendance_pct >= 75
                                ? "amber"
                                : "rose"
                        }
                      >
                        {row.attendance_pct != null ? `${row.attendance_pct}%` : "—"}
                      </StatusBadge>
                    </div>
                    <progress
                      className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[#0f1e3c] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-[#0f1e3c]"
                      value={Math.min(100, row.attendance_pct ?? 0)}
                      max={100}
                      aria-label={`${row.class} attendance ${row.attendance_pct != null ? `${row.attendance_pct}%` : "unavailable"}`}
                    />
                  </div>
                ))}
              </div>
            </AttendanceCard>
          ) : null}
        </>
      )}
    </div>
  );
}
