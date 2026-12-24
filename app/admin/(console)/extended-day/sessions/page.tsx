"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, formatTime, type ExtProgramme, type ExtSession, type ExtSupervisionCheck } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

const TODAY = new Date().toISOString().slice(0, 10);

export default function SessionsPage() {
  const [sessions, setSessions] = useState<ExtSession[]>([]);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [ratioChecks, setRatioChecks] = useState<Record<string, ExtSupervisionCheck>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [progId, setProgId] = useState("");
  const [title, setTitle] = useState("");
  const [sessionDate, setSessionDate] = useState(TODAY);
  const [startsAt, setStartsAt] = useState("15:30");
  const [endsAt, setEndsAt] = useState("17:00");
  const [venueLabel, setVenueLabel] = useState("");
  const [minStaff, setMinStaff] = useState("1");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, p] = await Promise.all([extApi.listSessions(), extApi.listProgrammes()]);
      setSessions(s);
      setProgrammes(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!progId || !title.trim()) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.createSession({
        programme_id: progId,
        title: title.trim(),
        session_date: sessionDate,
        starts_at: startsAt,
        ends_at: endsAt,
        venue_label: venueLabel.trim() || null,
        min_staff_required: Number(minStaff) || 1,
      });
      setNotice("Session instance scheduled.");
      setTitle("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to schedule session");
    } finally {
      setCreating(false);
    }
  }

  async function checkRatio(sessionId: string) {
    setError(null);
    try {
      const res = await extApi.checkSupervision(sessionId);
      setRatioChecks((prev) => ({ ...prev, [sessionId]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Supervision check failed");
    }
  }

  async function updateStatus(sessionId: string, status: string) {
    setError(null);
    setNotice(null);
    try {
      await extApi.setSessionStatus(sessionId, status, status === "cancelled" ? "Cancelled by coordinator" : undefined);
      setNotice(`Session marked ${formatLabel(status)}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Session transition blocked");
    }
  }

  return (
    <div>
      <PageHero
        title="Sessions & Supervision Schedule"
        subtitle="Schedule daily or recurring extended-day session instances and verify staff-to-student supervision ratios before starting sessions."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Schedule Session Instance">
        <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="ext-form-grid">
            <div className="ext-field">
              <label htmlFor="sess-prog">Programme</label>
              <select id="sess-prog" className="ext-select" value={progId} onChange={(e) => setProgId(e.target.value)} required>
                <option value="">Select programme…</option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
                ))}
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="sess-title">Session Title</label>
              <input id="sess-title" className="ext-input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Week 4 Build Lab" />
            </div>
            <div className="ext-field">
              <label htmlFor="sess-date">Date</label>
              <input id="sess-date" type="date" className="ext-input" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="sess-start">Start Time</label>
              <input id="sess-start" type="time" className="ext-input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="sess-end">End Time</label>
              <input id="sess-end" type="time" className="ext-input" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="sess-venue">Venue</label>
              <input id="sess-venue" className="ext-input" value={venueLabel} onChange={(e) => setVenueLabel(e.target.value)} placeholder="STEM Lab B" />
            </div>
            <div className="ext-field">
              <label htmlFor="sess-staff">Min Staff Required</label>
              <input id="sess-staff" type="number" min={1} max={50} className="ext-input" value={minStaff} onChange={(e) => setMinStaff(e.target.value)} />
            </div>
          </div>
          <div className="ext-actions">
            <button type="submit" className="ext-btn ext-btn-primary" disabled={creating}>
              {creating ? "Scheduling…" : "Create Session"}
            </button>
          </div>
        </form>
      </GlassCard>

      <GlassCard title={`Session Instances (${sessions.length})`}>
        {sessions.length === 0 ? (
          <EmptyState message={loading ? "Loading sessions…" : "No session instances scheduled yet."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Session / Programme</th>
                  <th>Venue</th>
                  <th>Supervision Check</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => {
                  const chk = ratioChecks[s.id];
                  return (
                    <tr key={s.id}>
                      <td className="ext-tabular">
                        <strong>{s.session_date}</strong>
                        <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>
                          {formatTime(s.starts_at)} – {formatTime(s.ends_at)}
                        </div>
                      </td>
                      <td>
                        <strong>{s.title}</strong>
                        <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>{s.programme_title}</div>
                      </td>
                      <td>{s.venue_label ?? "—"}</td>
                      <td className="ext-tabular">
                        {chk ? (
                          <span className={`ext-pill ${chk.meets_supervision ? "ext-pill-success" : "ext-pill-danger"}`}>
                            {chk.assigned_staff}/{chk.required_staff} staff ({chk.active_students} students)
                          </span>
                        ) : (
                          <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void checkRatio(s.id)}>
                            Verify Ratio
                          </button>
                        )}
                      </td>
                      <td><StatusPill status={s.status} /></td>
                      <td>
                        <div className="ext-actions">
                          {s.status === "scheduled" ? (
                            <button type="button" className="ext-btn ext-btn-primary ext-btn-sm" onClick={() => void updateStatus(s.id, "in_progress")}>
                              Start
                            </button>
                          ) : null}
                          {s.status === "in_progress" ? (
                            <button type="button" className="ext-btn ext-btn-gold ext-btn-sm" onClick={() => void updateStatus(s.id, "completed")}>
                              Complete
                            </button>
                          ) : null}
                          {s.status !== "cancelled" && s.status !== "completed" ? (
                            <button type="button" className="ext-btn ext-btn-danger ext-btn-sm" onClick={() => void updateStatus(s.id, "cancelled")}>
                              Cancel
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
