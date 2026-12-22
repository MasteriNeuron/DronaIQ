"use client";

import { useEffect, useMemo, useState } from "react";
import type { AttendanceDirectory } from "../_lib/directory";
import {
  attendanceApi,
  computeRollCallStats,
  isFutureIstDate,
  todayIstYmd,
  validateOverrideReason,
  type AttendanceMode,
  type SectionDailyResponse,
  type StudentAttendanceStatus,
} from "../_lib/api";
import {
  AttendanceCard,
  EmptyState,
  InlineBanner,
  StatusBadge,
} from "../_components/AttendanceUI";

const STATUS_OPTIONS: ReadonlyArray<{ value: StudentAttendanceStatus; label: string }> = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
  { value: "half_day", label: "Half Day" },
  { value: "excused", label: "Excused" },
];

interface StudentMarkDraft {
  student_id: string;
  admission_no: string;
  full_name: string;
  roll_no: number | null;
  status: StudentAttendanceStatus;
  arrival_time: string;
  remarks: string;
  source: string | null;
}

export function RollCallConsole({
  directory,
  initialSectionId,
  initialDate,
}: {
  directory: AttendanceDirectory;
  initialSectionId?: string;
  initialDate?: string;
}) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [sectionId, setSectionId] = useState(
    (initialSectionId && directory.sections.some((s) => s.id === initialSectionId)
      ? initialSectionId
      : directory.sections[0]?.id) ?? "",
  );
  const [date, setDate] = useState(initialDate || todayIstYmd());
  const [mode, setMode] = useState<AttendanceMode>("daily");
  const [periodNo, setPeriodNo] = useState<number>(1);
  const [subjectId, setSubjectId] = useState<string>("");
  const [overrideReason, setOverrideReason] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [sessionMeta, setSessionMeta] = useState<SectionDailyResponse["session"]>(null);
  const [rows, setRows] = useState<StudentMarkDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [locking, setLocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const futureDate = useMemo(() => isFutureIstDate(date), [date]);
  const isLocked = sessionMeta?.status === "locked";
  const teacherBlockedByLock = isLocked && directory.isTeacher;
  const requiresOverride = isLocked && directory.isOffice;

  useEffect(() => {
    if (!sectionId || !sessionId) {
      let active = true;
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    let active = true;
    attendanceApi
      .getSectionDaily(sectionId, date, sessionId)
      .then((res) => {
        if (!active) return;
        setSessionMeta(res.session);
        setRows(
          (res.items ?? []).map((item) => ({
            student_id: item.student_id,
            admission_no: item.admission_no,
            full_name: item.full_name,
            roll_no: item.roll_no,
            status: item.status ?? "present",
            arrival_time: item.arrival_time ? item.arrival_time.slice(0, 5) : "",
            remarks: item.remarks ?? "",
            source: item.source,
          })),
        );
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setRows([]);
        setSessionMeta(null);
        setError(e instanceof Error ? e.message : "Failed to load section roster.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sectionId, date, sessionId]);

  const stats = useMemo(
    () => computeRollCallStats(rows.map((r) => r.status)),
    [rows],
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        r.admission_no.toLowerCase().includes(q) ||
        String(r.roll_no ?? "").includes(q),
    );
  }, [rows, searchQuery]);

  function updateRow(studentId: string, patch: Partial<StudentMarkDraft>) {
    setRows((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, ...patch } : r)));
  }

  function bulkSetStatus(status: StudentAttendanceStatus) {
    setRows((prev) => prev.map((r) => ({ ...r, status })));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sectionId || !sessionId || rows.length === 0 || futureDate || teacherBlockedByLock) return;

    if (requiresOverride) {
      const check = validateOverrideReason(overrideReason);
      if (!check.valid) {
        setError(check.error ?? "Override reason required.");
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await attendanceApi.markSession({
        academic_session_id: sessionId,
        section_id: sectionId,
        attendance_date: date,
        mode,
        ...(mode === "period" ? { period_no: periodNo, subject_id: subjectId || null } : {}),
        ...(requiresOverride ? { override_reason: overrideReason.trim() } : {}),
        records: rows.map((r) => ({
          student_id: r.student_id,
          status: r.status,
          arrival_time: r.arrival_time ? r.arrival_time : null,
          remarks: r.remarks.trim() ? r.remarks.trim() : null,
        })),
      });
      setNotice(
        `Saved ${res.records_upserted} student record${res.records_upserted === 1 ? "" : "s"} (${res.status}). ${res.events_emitted} absence/late notification event${res.events_emitted === 1 ? "" : "s"} queued.`,
      );
      setOverrideReason("");
      const refreshed = await attendanceApi.getSectionDaily(sectionId, date, sessionId);
      setSessionMeta(refreshed.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit attendance.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLockSession() {
    if (!sessionMeta?.id || isLocked) return;
    setLocking(true);
    setError(null);
    setNotice(null);
    try {
      await attendanceApi.lockSession(sessionMeta.id);
      setNotice("Attendance session locked. Further changes require an audited office override.");
      const refreshed = await attendanceApi.getSectionDaily(sectionId, date, sessionId);
      setSessionMeta(refreshed.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not lock session.");
    } finally {
      setLocking(false);
    }
  }

  const activeSectionLabel =
    directory.sections.find((s) => s.id === sectionId)?.display_label ?? "Select Section";

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="att-hero">
        <div className="att-hero-inner">
          <div>
            <div className="att-eyebrow">Fast Roll-Call · Atomic Batch Submission</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Roll-Call — {activeSectionLabel}
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              Mark daily or period-wise attendance in seconds. Locked sessions protect submitted
              registers and enforce audited Principal/Office overrides.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 att-no-print">
            {sessionMeta ? (
              <StatusBadge tone={isLocked ? "rose" : "emerald"}>
                {isLocked ? "🔒 Locked" : `✓ ${sessionMeta.status}`}
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber">Not Submitted Yet</StatusBadge>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="att-btn att-btn-secondary"
            >
              🖨 Print Register
            </button>
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}
      {futureDate ? (
        <InlineBanner
          tone="warning"
          message="Future dates cannot be marked. Select today or an earlier school day."
        />
      ) : null}
      {teacherBlockedByLock ? (
        <InlineBanner
          tone="warning"
          message="This attendance session is locked. Contact the Principal or School Office for an audited correction."
        />
      ) : null}

      {/* Controls Bar */}
      <AttendanceCard className="p-4 att-no-print">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Session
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
            Section ({directory.isTeacher ? "Assigned Only" : "All"})
            <select
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="att-select"
            >
              {directory.sections.length === 0 ? (
                <option value="">No sections assigned</option>
              ) : (
                directory.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.display_label}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Date
            <input
              type="date"
              value={date}
              max={todayIstYmd()}
              onChange={(e) => setDate(e.target.value)}
              className="att-input"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Mode
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as AttendanceMode)}
              className="att-select"
            >
              <option value="daily">Daily Roll-Call</option>
              <option value="period">Period-wise</option>
            </select>
          </label>

          {mode === "period" ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Period (1–12)
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={periodNo}
                  onChange={(e) => setPeriodNo(Math.min(12, Math.max(1, Number(e.target.value) || 1)))}
                  className="att-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Subject
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="att-select"
                >
                  <option value="">Any</option>
                  {directory.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Filter Student
              <input
                type="search"
                placeholder="Name, roll or adm no…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="att-input"
              />
            </label>
          )}
        </div>
      </AttendanceCard>

      {/* Live Counter & Bulk Action Bar */}
      <AttendanceCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusBadge tone="navy">Total {stats.total}</StatusBadge>
            <StatusBadge tone="emerald">Present {stats.present}</StatusBadge>
            <StatusBadge tone="rose">Absent {stats.absent}</StatusBadge>
            <StatusBadge tone="amber">Late {stats.late}</StatusBadge>
            <StatusBadge tone="sky">Excused {stats.excused}</StatusBadge>
            <StatusBadge tone="gold">
              Rate {stats.attendancePct != null ? `${stats.attendancePct}%` : "—"}
            </StatusBadge>
          </div>
          <div className="flex flex-wrap gap-2 att-no-print">
            <button
              type="button"
              disabled={teacherBlockedByLock || rows.length === 0}
              onClick={() => bulkSetStatus("present")}
              className="att-btn att-btn-secondary py-1.5 text-xs"
            >
              Mark All Present
            </button>
            <button
              type="button"
              disabled={teacherBlockedByLock || rows.length === 0}
              onClick={() => bulkSetStatus("absent")}
              className="att-btn att-btn-danger py-1.5 text-xs"
            >
              Mark All Absent
            </button>
          </div>
        </div>
      </AttendanceCard>

      {/* Roster Table */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <AttendanceCard className="overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">Loading section roster…</div>
          ) : rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No enrolled students found"
                description="No active students are enrolled in this section for the selected academic session."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Roll</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Arrival</th>
                    <th className="px-4 py-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
                    <tr key={row.student_id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-600">
                        {row.roll_no ?? "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#0f1e3c]">{row.full_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.admission_no}
                          {row.source === "biometric_adms" ? " · Biometric" : ""}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="att-pill-group">
                          {STATUS_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={teacherBlockedByLock}
                              data-selected={row.status === opt.value ? opt.value : undefined}
                              onClick={() => updateRow(row.student_id, { status: opt.value })}
                              className="att-pill"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="time"
                          aria-label={`Arrival time for ${row.full_name}`}
                          disabled={teacherBlockedByLock}
                          value={row.arrival_time}
                          onChange={(e) =>
                            updateRow(row.student_id, { arrival_time: e.target.value })
                          }
                          className="att-input w-28 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="text"
                          maxLength={500}
                          aria-label={`Remarks for ${row.full_name}`}
                          disabled={teacherBlockedByLock}
                          placeholder="Optional note…"
                          value={row.remarks}
                          onChange={(e) => updateRow(row.student_id, { remarks: e.target.value })}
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

        {/* Audited Override Reason (when Principal/Office edits a locked session) */}
        {requiresOverride ? (
          <AttendanceCard className="border-amber-200 bg-amber-50/70 p-4 att-no-print">
            <label className="flex flex-col gap-1.5 text-xs font-bold text-amber-900">
              Mandatory Audit Override Reason (Locked Session)
              <input
                type="text"
                required
                minLength={5}
                maxLength={500}
                placeholder="Explain why this locked attendance session is being corrected (min 5 characters)…"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                className="att-input"
              />
            </label>
          </AttendanceCard>
        ) : null}

        {/* Submit & Lock Action Bar */}
        {rows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 att-no-print">
            <div>
              {sessionMeta?.id && !isLocked && mode === "daily" ? (
                <button
                  type="button"
                  disabled={locking}
                  onClick={() => void handleLockSession()}
                  className="att-btn att-btn-secondary"
                >
                  {locking ? "Locking…" : "🔒 Lock Submitted Session"}
                </button>
              ) : null}
            </div>
            <button
              type="submit"
              disabled={submitting || futureDate || teacherBlockedByLock}
              className="att-btn att-btn-primary"
            >
              {submitting
                ? "Submitting…"
                : requiresOverride
                  ? "Submit Audited Override"
                  : mode === "period"
                    ? `Submit Period ${periodNo} Attendance`
                    : "Submit Daily Roll-Call"}
            </button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
