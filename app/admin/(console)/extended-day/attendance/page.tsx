"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  extApi,
  formatLabel,
  formatTime,
  type ExtAttendanceRow,
  type ExtSafeAccommodation,
  type ExtSession,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function AttendanceRollCallPage() {
  const [sessions, setSessions] = useState<ExtSession[]>([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [rows, setRows] = useState<ExtAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [markStudentId, setMarkStudentId] = useState("");
  const [markStatus, setMarkStatus] = useState<"expected" | "present" | "late" | "absent">("present");
  const [markNotes, setMarkNotes] = useState("");

  const [accStudent, setAccStudent] = useState<string | null>(null);
  const [accommodations, setAccommodations] = useState<ExtSafeAccommodation[]>([]);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const s = await extApi.listSessions();
      setSessions(s);
      if (s.length > 0 && !selectedSession) {
        setSelectedSession(s[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    } finally {
      setLoading(false);
    }
  }, [selectedSession]);

  const loadAttendance = useCallback(async () => {
    if (!selectedSession) {
      setRows([]);
      return;
    }
    setError(null);
    try {
      const a = await extApi.listAttendance({ session_id: selectedSession });
      setRows(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session attendance");
    }
  }, [selectedSession]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSessions();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadSessions]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAttendance();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAttendance]);

  async function handleMark(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSession || !markStudentId.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.markAttendance({
        session_id: selectedSession,
        student_id: markStudentId.trim(),
        status: markStatus,
        notes: markNotes.trim() || null,
      });
      setNotice(`Session attendance marked ${formatLabel(markStatus)} (isolated from M8 school attendance).`);
      setMarkStudentId("");
      setMarkNotes("");
      void loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to mark attendance");
    }
  }

  async function handleCorrect(row: ExtAttendanceRow) {
    const newStatus = window.prompt("New status (expected, present, late, absent):", row.status);
    if (!newStatus) return;
    const reason = window.prompt("Mandatory correction reason (min 5 characters):");
    if (!reason || reason.trim().length < 5) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.correctAttendance(row.id, newStatus.trim(), reason.trim());
      setNotice("Authorised attendance correction logged in immutable audit trail.");
      void loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Correction failed");
    }
  }

  async function inspectSafeAccommodations(studentId: string, studentName: string) {
    setError(null);
    try {
      const list = await extApi.safeAccommodations(studentId);
      setAccStudent(studentName);
      setAccommodations(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to inspect M34 operational accommodations");
    }
  }

  return (
    <div>
      <PageHero
        title="Extended-Day Attendance & Roll-Call"
        subtitle="Session-specific attendance strictly isolated from M8 school attendance. Checkout and early departures must be verified on the Check-In / Pickup Console."
        actions={
          <Link href="/admin/extended-day/check-in-out" className="ext-btn ext-btn-gold">
            Go to Pickup Verification Console
          </Link>
        }
      />

      <Banner
        kind="info"
        message="M8 Isolation Policy: Attendance recorded here applies solely to Module 35 extended-day sessions and never overwrites Module 8 daily school attendance. Checkout status cannot be set here without verified pickup."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title="Session Roll-Call"
        actions={
          <select
            className="ext-select"
            style={{ width: 280 }}
            value={selectedSession}
            onChange={(e) => setSelectedSession(e.target.value)}
          >
            <option value="">Select session…</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.session_date} · {formatTime(s.starts_at)} · {s.title}
              </option>
            ))}
          </select>
        }
      >
        <form onSubmit={handleMark} className="ext-form-grid" style={{ marginBottom: 18, alignItems: "end" }}>
          <div className="ext-field">
            <label htmlFor="att-stu">Student UUID</label>
            <input id="att-stu" className="ext-input" value={markStudentId} onChange={(e) => setMarkStudentId(e.target.value)} required placeholder="Enrolled student UUID" />
          </div>
          <div className="ext-field">
            <label htmlFor="att-st">Roll-Call Status</label>
            <select id="att-st" className="ext-select" value={markStatus} onChange={(e) => setMarkStatus(e.target.value as typeof markStatus)}>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
              <option value="expected">Expected</option>
            </select>
          </div>
          <div className="ext-field">
            <label htmlFor="att-note">Note</label>
            <input id="att-note" className="ext-input" value={markNotes} onChange={(e) => setMarkNotes(e.target.value)} placeholder="Optional session note" />
          </div>
          <div>
            <button type="submit" className="ext-btn ext-btn-primary" disabled={!selectedSession}>
              Mark Attendance
            </button>
          </div>
        </form>

        {rows.length === 0 ? (
          <EmptyState message={loading ? "Loading roll-call…" : "No attendance records for this session yet."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Check-In / Out</th>
                  <th>Safety Flag</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.student_name}</strong>
                      {r.correction_reason ? (
                        <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>Corrected: {r.correction_reason}</div>
                      ) : null}
                    </td>
                    <td><StatusPill status={r.status} /></td>
                    <td className="ext-tabular" style={{ fontSize: 12 }}>
                      In: {r.checked_in_at ? new Date(r.checked_in_at).toLocaleTimeString() : "—"}
                      <br />
                      Out: {r.checked_out_at ? new Date(r.checked_out_at).toLocaleTimeString() : "—"}
                    </td>
                    <td>
                      {r.has_restricted_pickup ? (
                        <span className="ext-pill ext-pill-danger">Restricted Pickup Alert</span>
                      ) : (
                        <span className="ext-pill ext-pill-neutral">Standard</span>
                      )}
                    </td>
                    <td>
                      <div className="ext-actions">
                        <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void handleCorrect(r)}>
                          Correct
                        </button>
                        <button
                          type="button"
                          className="ext-btn ext-btn-secondary ext-btn-sm"
                          onClick={() => void inspectSafeAccommodations(r.student_id, r.student_name)}
                        >
                          M34 Operational Notes
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {accStudent ? (
        <GlassCard
          title={`Approved Operational Accommodations (M34 Read-Only) — ${accStudent}`}
          actions={
            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => setAccStudent(null)}>
              Close
            </button>
          }
        >
          <p style={{ fontSize: 12.5, color: "var(--ext-muted)", marginTop: 0 }}>
            Minimal operational guidance only from Module 34. Zero medical diagnoses, clinical profiles, or safeguarding case data are ever exposed here.
          </p>
          {accommodations.length === 0 ? (
            <EmptyState message="No active operational accommodations on file for this student." />
          ) : (
            <ul>
              {accommodations.map((acc, i) => (
                <li key={i} style={{ marginBottom: 8 }}>
                  <strong>{formatLabel(acc.kind)}:</strong> {acc.instruction}
                  {acc.effective_to ? ` (until ${acc.effective_to})` : ""}
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      ) : null}
    </div>
  );
}
