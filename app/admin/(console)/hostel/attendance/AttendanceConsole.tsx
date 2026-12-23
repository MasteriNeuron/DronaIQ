"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  describeHostelError,
  type EditableRollcallMarkStatus,
  formatDate,
  formatDateTime,
  hostelApi,
  type HostelRecord,
  type RollcallDetail,
  type RollcallListItem,
  type RollcallSession,
  todayIsoDate,
} from "../_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  KpiTile,
  LoadingBlock,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

const MARK_OPTIONS: ReadonlyArray<{ value: EditableRollcallMarkStatus; label: string }> = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
  { value: "medical_room", label: "Medical Room" },
  { value: "excused", label: "Excused" },
];

export function AttendanceConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [rollcalls, setRollcalls] = useState<RollcallListItem[]>([]);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<RollcallDetail | null>(null);

  const [openDate, setOpenDate] = useState(todayIsoDate());
  const [openSession, setOpenSession] = useState<RollcallSession>("night");

  const [draftMarks, setDraftMarks] = useState<
    Record<string, { status: EditableRollcallMarkStatus; note: string }>
  >({});

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadHostels = useCallback(async () => {
    try {
      const list = await hostelApi.listHostels();
      setHostels(list);
      const param = new URLSearchParams(window.location.search).get("hostel");
      const first = list[0];
      setHostelId(param && list.some((h) => h.id === param) ? param : first ? first.id : "");
    } catch (err) {
      setError(describeHostelError(err));
      setLoading(false);
    }
  }, []);

  const loadList = useCallback(async () => {
    if (!hostelId) {
      setRollcalls([]);
      setDetail(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await hostelApi.listRollcalls(hostelId);
      setRollcalls(list);
      const first = list[0];
      setActiveId((prev) => (prev && list.some((r) => r.id === prev) ? prev : first ? first.id : ""));
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      return;
    }
    setError(null);
    try {
      const rc = await hostelApi.getRollcall(id);
      setDetail(rc);
      setDraftMarks({});
    } catch (err) {
      setError(describeHostelError(err));
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHostels();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHostels]);

  useEffect(() => {
    if (!hostelId) return;
    const id = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(id);
  }, [hostelId, loadList]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadDetail(activeId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [activeId, loadDetail]);

  const summary = useMemo(() => {
    if (!detail) return { total: 0, present: 0, absent: 0, onLeave: 0, unmarked: 0 };
    let present = 0;
    let absent = 0;
    let onLeave = 0;
    let unmarked = 0;
    for (const m of detail.marks) {
      if (m.status === "present" || m.status === "late") present += 1;
      else if (m.status === "absent") absent += 1;
      else if (m.status === "on_leave") onLeave += 1;
      else if (m.status === "unmarked") unmarked += 1;
    }
    return { total: detail.marks.length, present, absent, onLeave, unmarked };
  }, [detail]);

  const handleOpenRollcall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostelId) return;
    setBusy(true);
    setError(null);
    try {
      const rc = await hostelApi.openRollcall(hostelId, {
        roll_date: openDate,
        session: openSession,
      });
      setNotice(
        `Roll-call opened for ${formatDate(rc.roll_date)} (${rc.session}). ${rc.unmarked} boarder(s) awaiting marks; boarders on leave are auto-marked.`,
      );
      await loadList();
      setActiveId(rc.id);
      await loadDetail(rc.id);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const setStudentDraft = (
    studentId: string,
    status: EditableRollcallMarkStatus,
    note?: string,
  ) => {
    setDraftMarks((prev) => {
      const current = prev[studentId];
      return {
        ...prev,
        [studentId]: {
          status,
          note: note !== undefined ? note : (current?.note ?? ""),
        },
      };
    });
  };

  const markRemainingPresent = () => {
    if (!detail) return;
    const next: Record<string, { status: EditableRollcallMarkStatus; note: string }> = {
      ...draftMarks,
    };
    for (const row of detail.marks) {
      if (row.status === "unmarked" && !next[row.student_id]) {
        next[row.student_id] = { status: "present", note: row.note ?? "" };
      }
    }
    setDraftMarks(next);
  };

  const handleSaveMarks = async () => {
    if (!detail) return;
    const entries = Object.entries(draftMarks).map(([student_id, v]) => ({
      student_id,
      status: v.status,
      note: v.note.trim() ? v.note.trim() : null,
    }));
    if (entries.length === 0) {
      setNotice("No unsaved mark changes.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.markRollcall(detail.id, entries);
      setNotice(`Saved ${res.marked} mark(s). Remaining unmarked: ${res.unmarked}.`);
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.finalizeRollcall(detail.id);
      setNotice(
        `Roll-call finalized and frozen. ${res.absent} absent boarder(s) flagged and guardians notified in-app.`,
      );
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const draftCount = Object.keys(draftMarks).length;

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Attendance · Morning · Evening · Night"
        title="Hostel Roll-Call Register"
        subtitle="Open today or yesterday's hostel roll-call, record boarder attendance (boarders on leave are auto-marked), and finalize to freeze and notify guardians of absentees."
        actions={
          <button
            type="button"
            className="hst-btn hst-btn-hero"
            onClick={() => void loadList()}
            disabled={loading}
          >
            Refresh
          </button>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}
      {notice ? (
        <FeedbackBanner tone="ok" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker hostels={hostels} value={hostelId} onChange={setHostelId} />
        </div>
        <form
          onSubmit={(e) => void handleOpenRollcall(e)}
          className="hst-toolbar-group"
          aria-label="Open roll-call"
        >
          <input
            type="date"
            aria-label="Roll-call date"
            className="hst-input"
            style={{ width: "auto" }}
            value={openDate}
            onChange={(e) => setOpenDate(e.target.value)}
          />
          <select
            aria-label="Roll-call session"
            className="hst-select"
            style={{ width: "auto" }}
            value={openSession}
            onChange={(e) => setOpenSession(e.target.value as RollcallSession)}
          >
            <option value="morning">Morning</option>
            <option value="evening">Evening</option>
            <option value="night">Night</option>
          </select>
          <button type="submit" className="hst-btn hst-btn-primary" disabled={busy || !hostelId}>
            Open Roll-Call
          </button>
        </form>
      </section>

      <div className="hst-grid-2" style={{ gridTemplateColumns: "340px minmax(0, 1fr)" }}>
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Recent Sessions ({rollcalls.length})</h2>
              <p className="hst-card-sub">Select a roll-call to inspect or mark.</p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock />
          ) : rollcalls.length === 0 ? (
            <EmptyState
              title="No roll-calls yet"
              detail="Open a morning, evening, or night roll-call above."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {rollcalls.map((rc) => {
                const selected = rc.id === activeId;
                return (
                  <button
                    key={rc.id}
                    type="button"
                    onClick={() => setActiveId(rc.id)}
                    style={{
                      textAlign: "left",
                      padding: "13px 16px",
                      border: 0,
                      borderBottom: "1px solid var(--hst-border)",
                      background: selected ? "#edf3fb" : "#ffffff",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: "var(--hst-navy)" }}>
                        {formatDate(rc.roll_date)} ·{" "}
                        <span style={{ textTransform: "capitalize" }}>{rc.session}</span>
                      </div>
                      <div className="hst-hint hst-num">
                        {rc.present} present · {rc.absent} absent · {rc.on_leave} on leave ·{" "}
                        {rc.unmarked} unmarked
                      </div>
                    </div>
                    <StatusBadge value={rc.status} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">
                {detail
                  ? `${formatDate(detail.roll_date)} · ${detail.session.toUpperCase()} Roll-Call`
                  : "Roll-Call Sheet"}
              </h2>
              <p className="hst-card-sub">
                {detail?.status === "finalized"
                  ? `Finalized on ${formatDateTime(detail.finalized_at)} (immutable).`
                  : "Medical room is an attendance location only; clinical details remain in M22 Medical."}
              </p>
            </div>
            {detail && detail.status === "open" ? (
              <div className="hst-row-actions">
                <button
                  type="button"
                  className="hst-btn hst-btn-ghost hst-btn-sm"
                  onClick={markRemainingPresent}
                >
                  Mark Unmarked Present
                </button>
                <button
                  type="button"
                  className="hst-btn hst-btn-primary hst-btn-sm"
                  disabled={busy || draftCount === 0}
                  onClick={() => void handleSaveMarks()}
                >
                  Save Marks ({draftCount})
                </button>
                <button
                  type="button"
                  className="hst-btn hst-btn-gold hst-btn-sm"
                  disabled={busy || summary.unmarked > 0 || draftCount > 0}
                  title={
                    summary.unmarked > 0 || draftCount > 0
                      ? "Save all changes and ensure zero unmarked boarders before finalizing"
                      : "Freeze roll-call and notify guardians of absentees"
                  }
                  onClick={() => void handleFinalize()}
                >
                  Finalize Roll-Call
                </button>
              </div>
            ) : null}
          </div>

          {!detail ? (
            <EmptyState
              title="Select or open a roll-call"
              detail="Choose a session from the left panel or open a new session for today/yesterday."
            />
          ) : (
            <div className="hst-card-body">
              <div className="hst-kpi-grid" style={{ marginBottom: 16 }}>
                <KpiTile label="Boarders" value={summary.total} />
                <KpiTile label="Present / Late" value={summary.present} tone="ok" />
                <KpiTile
                  label="Absent"
                  value={summary.absent}
                  tone={summary.absent > 0 ? "danger" : "default"}
                />
                <KpiTile
                  label="Unmarked"
                  value={summary.unmarked}
                  sub={`${summary.onLeave} auto-marked on leave`}
                  tone={summary.unmarked > 0 ? "warn" : "ok"}
                />
              </div>

              {detail.marks.length === 0 ? (
                <EmptyState
                  title="No boarders on this roll-call"
                  detail="Only checked-in boarders as of the roll-call date are included."
                />
              ) : (
                <div className="hst-table-wrap">
                  <table className="hst-table">
                    <thead>
                      <tr>
                        <th>Boarder</th>
                        <th>Status</th>
                        <th>Mark</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.marks.map((row) => {
                        const isOnLeave = row.status === "on_leave";
                        const isFrozen = detail.status === "finalized" || isOnLeave;
                        const draft = draftMarks[row.student_id];
                        const effectiveStatus = draft ? draft.status : row.status;
                        const effectiveNote = draft ? draft.note : (row.note ?? "");

                        return (
                          <tr key={row.student_id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{row.student_name}</div>
                              <div className="hst-hint">{row.class_label ?? "—"}</div>
                            </td>
                            <td>
                              <StatusBadge value={effectiveStatus} />
                            </td>
                            <td>
                              {isFrozen ? (
                                <span className="hst-hint">
                                  {isOnLeave ? "Auto-marked (on leave)" : "Finalized"}
                                </span>
                              ) : (
                                <select
                                  aria-label={`Mark for ${row.student_name}`}
                                  className="hst-select"
                                  style={{ width: "auto", minWidth: 150 }}
                                  value={
                                    effectiveStatus === "unmarked" ? "" : effectiveStatus
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value as EditableRollcallMarkStatus | "";
                                    if (val) setStudentDraft(row.student_id, val);
                                  }}
                                >
                                  <option value="">Select mark...</option>
                                  {MARK_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td>
                              {isFrozen ? (
                                <span className="hst-hint">{row.note ?? "—"}</span>
                              ) : (
                                <input
                                  aria-label={`Note for ${row.student_name}`}
                                  className="hst-input"
                                  maxLength={200}
                                  placeholder="Optional note"
                                  value={effectiveNote}
                                  onChange={(e) => {
                                    const statusToUse: EditableRollcallMarkStatus =
                                      effectiveStatus === "unmarked" ||
                                      effectiveStatus === "on_leave"
                                        ? "present"
                                        : effectiveStatus;
                                    setStudentDraft(row.student_id, statusToUse, e.target.value);
                                  }}
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
