"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  Lock,
  MessageSquarePlus,
  RefreshCw,
} from "lucide-react";
import {
  isUuid,
  medicalApi,
  MedicalApiError,
  type WelfareCase,
  type WelfareCaseNote,
  type WelfareReferral,
} from "../_lib/api";
import {
  formatMedicalDate,
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "../_components/MedicalUI";

export function WelfareConsole() {
  const [referrals, setReferrals] = useState<WelfareReferral[]>([]);
  const [cases, setCases] = useState<WelfareCase[]>([]);
  const [selectedCase, setSelectedCase] = useState<WelfareCase | null>(null);
  const [caseNotes, setCaseNotes] = useState<WelfareCaseNote[]>([]);
  const [notesRestricted, setNotesRestricted] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New referral form
  const [refStudentId, setRefStudentId] = useState("");
  const [refRoute, setRefRoute] = useState<"counselling" | "safeguarding">("counselling");
  const [refUrgency, setRefUrgency] = useState<"routine" | "soon" | "urgent">("routine");
  const [refReason, setRefReason] = useState("");

  // New direct case form
  const [caseStudentId, setCaseStudentId] = useState("");
  const [caseKind, setCaseKind] = useState<"wellbeing" | "counselling" | "safeguarding">("counselling");
  const [caseSeverity, setCaseSeverity] = useState<"low" | "moderate" | "high" | "critical">("moderate");
  const [caseConcern, setCaseConcern] = useState("");

  // Decline referral note
  const [declineNote, setDeclineNote] = useState("");

  // Case actions
  const [newNoteBody, setNewNoteBody] = useState("");
  const [fuDate, setFuDate] = useState("");
  const [fuPurpose, setFuPurpose] = useState("");
  const [escalateReason, setEscalateReason] = useState("");
  const [closeNote, setCloseNote] = useState("");

  const loadAll = useCallback(async () => {
    setError(null);
    const [rRes, cRes] = await Promise.allSettled([
      medicalApi.welfare.referrals({ limit: 50 }),
      medicalApi.welfare.cases({ limit: 50 }),
    ]);
    if (rRes.status === "fulfilled") setReferrals(rRes.value.items ?? []);
    if (cRes.status === "fulfilled") setCases(cRes.value.items ?? []);
    if (rRes.status === "rejected" && cRes.status === "rejected") {
      setError(cRes.reason);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [rRes, cRes] = await Promise.allSettled([
        medicalApi.welfare.referrals({ limit: 50 }),
        medicalApi.welfare.cases({ limit: 50 }),
      ]);
      if (!active) return;
      if (rRes.status === "fulfilled") setReferrals(rRes.value.items ?? []);
      if (cRes.status === "fulfilled") setCases(cRes.value.items ?? []);
      if (rRes.status === "rejected" && cRes.status === "rejected") {
        setError(cRes.reason);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const inspectCase = async (caseId: string) => {
    setError(null);
    setNotesRestricted(false);
    try {
      const detail = await medicalApi.welfare.getCase(caseId);
      setSelectedCase(detail);
      if (detail.visibility === "meta") {
        setCaseNotes([]);
        setNotesRestricted(true);
        return;
      }
      try {
        const notesRes = await medicalApi.welfare.notes(caseId);
        setCaseNotes(notesRes.items ?? []);
      } catch (noteErr) {
        if (noteErr instanceof MedicalApiError && (noteErr.status === 403 || noteErr.status === 404)) {
          setCaseNotes([]);
          setNotesRestricted(true);
        } else {
          setError(noteErr);
        }
      }
    } catch (err) {
      setError(err);
    }
  };

  const runAction = async (fn: () => Promise<void>, okMsg: string, reloadCaseId?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(okMsg);
      await loadAll();
      if (reloadCaseId) {
        await inspectCase(reloadCaseId);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <HeartHandshake size={13} aria-hidden />
              Confidential Counselling &amp; Safeguarding
            </span>
            <h1 className="med-hero-title med-display">Student Welfare &amp; Safeguarding Cases</h1>
            <p className="med-hero-subtitle">
              Strict role isolation: counsellors access counselling cases &amp; notes, safeguarding officers and
              principals access safeguarding cases. Principals never see counselling note contents.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="Append-Only Notes · Strict Isolation" />
            <button
              type="button"
              className="med-btn med-btn-ghost"
              onClick={() => {
                setLoading(true);
                void loadAll();
              }}
            >
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
      {error ? <MedErrorNotice error={error} onRetry={() => void loadAll()} /> : null}

      <div className="med-grid-2">
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">Referral Queue</h2>
              <p className="med-card-desc">Accept into a case or decline with a mandatory documented reason.</p>
            </div>
          </div>

          {loading ? (
            <div className="med-skeleton" style={{ height: 150 }} />
          ) : referrals.length === 0 ? (
            <MedEmptyState
              icon={<HeartHandshake size={26} />}
              title="No pending referrals in your queue"
              description="Only referrals matching your counselling or safeguarding designation appear here."
            />
          ) : (
            <>
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Referral</th>
                      <th>Student &amp; Reason</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {referrals.map((r) => (
                      <tr key={r.id}>
                        <td className="med-tabular" style={{ fontWeight: 600 }}>
                          {r.referral_no}
                          <div style={{ marginTop: 3 }}>
                            <MedBadge tone={r.route === "safeguarding" ? "coral" : "blue"}>{r.route}</MedBadge>
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.student_name ?? r.student_id.slice(0, 8)}</div>
                          <div style={{ fontSize: "0.8rem", color: "var(--med-muted)" }}>{r.reason}</div>
                        </td>
                        <td>
                          <MedBadge tone={severityTone(r.urgency ?? r.status)}>{r.status}</MedBadge>
                        </td>
                        <td>
                          {r.status === "submitted" ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                              <button
                                type="button"
                                className="med-btn med-btn-primary med-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(async () => {
                                    const opened = await medicalApi.welfare.openCase({
                                      student_id: r.student_id,
                                      kind: r.route,
                                      referral_id: r.id,
                                      severity: r.urgency === "urgent" ? "high" : "moderate",
                                    });
                                    setSelectedCase(opened);
                                  }, `Referral ${r.referral_no} accepted and case opened.`)
                                }
                              >
                                Accept &amp; Open
                              </button>
                              <button
                                type="button"
                                className="med-btn med-btn-secondary med-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(async () => {
                                    await medicalApi.welfare.declineReferral(
                                      r.id,
                                      declineNote.trim() || "Declined after intake review",
                                    );
                                  }, `Referral ${r.referral_no} declined.`)
                                }
                              >
                                Decline
                              </button>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="med-field">
                <label className="med-label">Decline Reason (min 5 chars when clicking Decline)</label>
                <input className="med-input" value={declineNote} onChange={(e) => setDeclineNote(e.target.value)} placeholder="e.g. Duplicate referral — student already supported" />
              </div>
            </>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <form
            className="med-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isUuid(refStudentId)) {
                setError(new Error("Enter a valid Student UUID."));
                return;
              }
              void runAction(async () => {
                await medicalApi.welfare.refer({
                  student_id: refStudentId.trim(),
                  route: refRoute,
                  urgency: refUrgency,
                  reason: refReason.trim(),
                });
                setRefReason("");
              }, "Welfare referral submitted.");
            }}
          >
            <h3 className="med-card-title med-display">Submit Welfare Referral</h3>
            <div className="med-form-grid">
              <div className="med-field med-field-full">
                <label className="med-label">Student UUID</label>
                <input className="med-input med-tabular" value={refStudentId} onChange={(e) => setRefStudentId(e.target.value)} required />
              </div>
              <div className="med-field">
                <label className="med-label">Route</label>
                <select className="med-select" value={refRoute} onChange={(e) => setRefRoute(e.target.value as typeof refRoute)}>
                  <option value="counselling">Counselling</option>
                  <option value="safeguarding">Safeguarding (Auto-Urgent)</option>
                </select>
              </div>
              <div className="med-field">
                <label className="med-label">Urgency</label>
                <select className="med-select" value={refUrgency} onChange={(e) => setRefUrgency(e.target.value as typeof refUrgency)}>
                  <option value="routine">Routine</option>
                  <option value="soon">Soon</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="med-field med-field-full">
                <label className="med-label">Reason (min 10 chars)</label>
                <textarea className="med-textarea" value={refReason} onChange={(e) => setRefReason(e.target.value)} required minLength={10} />
              </div>
              <div className="med-field-full">
                <button type="submit" className="med-btn med-btn-secondary" disabled={busy || refReason.trim().length < 10}>
                  Submit Referral
                </button>
              </div>
            </div>
          </form>

          <form
            className="med-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isUuid(caseStudentId)) {
                setError(new Error("Enter a valid Student UUID."));
                return;
              }
              void runAction(async () => {
                const opened = await medicalApi.welfare.openCase({
                  student_id: caseStudentId.trim(),
                  kind: caseKind,
                  severity: caseSeverity,
                  concern: caseConcern.trim() || undefined,
                });
                setSelectedCase(opened);
                setCaseConcern("");
              }, "Welfare case opened.");
            }}
          >
            <h3 className="med-card-title med-display">Open Case Directly</h3>
            <p className="med-card-desc">Non-urgent counselling requires guardian counselling consent on file.</p>
            <div className="med-form-grid">
              <div className="med-field med-field-full">
                <label className="med-label">Student UUID</label>
                <input className="med-input med-tabular" value={caseStudentId} onChange={(e) => setCaseStudentId(e.target.value)} required />
              </div>
              <div className="med-field">
                <label className="med-label">Case Kind</label>
                <select className="med-select" value={caseKind} onChange={(e) => setCaseKind(e.target.value as typeof caseKind)}>
                  <option value="counselling">Counselling</option>
                  <option value="wellbeing">Wellbeing</option>
                  <option value="safeguarding">Safeguarding</option>
                </select>
              </div>
              <div className="med-field">
                <label className="med-label">Severity</label>
                <select className="med-select" value={caseSeverity} onChange={(e) => setCaseSeverity(e.target.value as typeof caseSeverity)}>
                  <option value="low">Low</option>
                  <option value="moderate">Moderate</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="med-field med-field-full">
                <label className="med-label">Initial Concern</label>
                <input className="med-input" value={caseConcern} onChange={(e) => setCaseConcern(e.target.value)} required />
              </div>
              <div className="med-field-full">
                <button type="submit" className="med-btn med-btn-primary" disabled={busy || !caseConcern.trim()}>
                  Open Case
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      <section className="med-card">
        <div className="med-card-header">
          <div>
            <h2 className="med-card-title med-display">Authorized Welfare Cases</h2>
            <p className="med-card-desc">
              Principals see metadata only for counselling cases (no concern text or notes) and full detail for safeguarding cases.
            </p>
          </div>
        </div>

        {cases.length === 0 ? (
          <MedEmptyState
            icon={<Lock size={26} />}
            title="No welfare cases visible in your role scope"
            description="Only cases permitted by your counselling, safeguarding, or leadership role are returned."
          />
        ) : (
          <div className="med-table-wrap">
            <table className="med-table">
              <thead>
                <tr>
                  <th>Case #</th>
                  <th>Student</th>
                  <th>Kind</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td className="med-tabular" style={{ fontWeight: 600 }}>{c.case_no}</td>
                    <td>{c.student_name ?? c.student_id.slice(0, 8)}</td>
                    <td>
                      <MedBadge tone={c.kind === "safeguarding" ? "coral" : "navy"}>{c.kind}</MedBadge>
                    </td>
                    <td>
                      <MedBadge tone={severityTone(c.severity)}>{c.severity}</MedBadge>
                    </td>
                    <td>
                      <MedBadge tone={c.status === "closed" ? "teal" : "amber"}>{c.status}</MedBadge>
                    </td>
                    <td>
                      <button type="button" className="med-btn med-btn-secondary med-btn-sm" onClick={() => void inspectCase(c.id)}>
                        Open Case
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedCase ? (
        <section className="med-card">
          <div className="med-card-header">
            <div>
              <h2 className="med-card-title med-display">
                Case {selectedCase.case_no}
                <MedBadge tone={selectedCase.kind === "safeguarding" ? "coral" : "navy"}>{selectedCase.kind}</MedBadge>
                <MedBadge tone="gold">v{selectedCase.version}</MedBadge>
                <MedBadge tone={selectedCase.status === "closed" ? "teal" : "amber"}>{selectedCase.status}</MedBadge>
              </h2>
              <p className="med-card-desc">
                Student: {selectedCase.student_name ?? selectedCase.student_id} · Opened {formatMedicalDateTime(selectedCase.created_at)}
              </p>
            </div>
            <MedPrivacyPill label={selectedCase.visibility === "meta" ? "Metadata-Only Scope" : "Confidential Full Scope"} />
          </div>

          {selectedCase.visibility === "meta" || notesRestricted ? (
            <MedBanner tone="info" title="Counselling confidentiality enforced">
              You have metadata-only oversight for this counselling case. Case concern details and confidential session
              notes are accessible only to designated counsellors.
            </MedBanner>
          ) : (
            <div className="med-grid-2">
              <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                {selectedCase.concern ? (
                  <MedBanner tone="info" title="Case Concern">
                    {selectedCase.concern}
                  </MedBanner>
                ) : null}

                <h3 className="med-card-title med-display">
                  <MessageSquarePlus size={16} aria-hidden />
                  Confidential Case Notes (Append-Only)
                </h3>
                {caseNotes.length === 0 ? (
                  <div style={{ fontSize: "0.84rem", color: "var(--med-muted)" }}>No notes recorded yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                    {caseNotes.map((n) => (
                      <div
                        key={n.id}
                        style={{
                          padding: "0.85rem 1rem",
                          borderRadius: "0.8rem",
                          background: "var(--med-surface-warm)",
                          border: "1px solid var(--med-border)",
                        }}
                      >
                        <div style={{ fontSize: "0.74rem", color: "var(--med-muted)", marginBottom: 4 }}>
                          {formatMedicalDateTime(n.created_at)}
                        </div>
                        <div style={{ fontSize: "0.86rem", whiteSpace: "pre-wrap" }}>{n.body}</div>
                      </div>
                    ))}
                  </div>
                )}

                {selectedCase.status !== "closed" ? (
                  <form
                    className="med-form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction(
                        async () => {
                          await medicalApi.welfare.addNote(selectedCase.id, newNoteBody.trim());
                          setNewNoteBody("");
                        },
                        "Confidential note appended.",
                        selectedCase.id,
                      );
                    }}
                  >
                    <div className="med-field med-field-full">
                      <label className="med-label">Add Confidential Note (cannot be edited or deleted)</label>
                      <textarea className="med-textarea" value={newNoteBody} onChange={(e) => setNewNoteBody(e.target.value)} required minLength={3} />
                    </div>
                    <div className="med-field-full">
                      <button type="submit" className="med-btn med-btn-primary med-btn-sm" disabled={busy || newNoteBody.trim().length < 3}>
                        Append Note
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                <h3 className="med-card-title med-display">
                  <CalendarClock size={16} aria-hidden />
                  Follow-ups
                </h3>
                {(selectedCase.followups ?? []).length === 0 ? (
                  <div style={{ fontSize: "0.84rem", color: "var(--med-muted)" }}>No follow-ups scheduled.</div>
                ) : (
                  <div className="med-table-wrap">
                    <table className="med-table">
                      <thead>
                        <tr>
                          <th>Due</th>
                          <th>Purpose</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(selectedCase.followups ?? []).map((f) => (
                          <tr key={f.id}>
                            <td className="med-tabular">{formatMedicalDate(f.due_on)}</td>
                            <td>{f.purpose ?? "—"}</td>
                            <td>
                              <MedBadge tone={severityTone(f.status)}>{f.status}</MedBadge>
                            </td>
                            <td>
                              {f.status === "open" ? (
                                <button
                                  type="button"
                                  className="med-btn med-btn-secondary med-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      async () => {
                                        await medicalApi.welfare.saveFollowup(selectedCase.id, { id: f.id, status: "done" });
                                      },
                                      "Follow-up marked done.",
                                      selectedCase.id,
                                    )
                                  }
                                >
                                  Done
                                </button>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {selectedCase.status !== "closed" ? (
                  <>
                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          async () => {
                            await medicalApi.welfare.saveFollowup(selectedCase.id, {
                              due_on: fuDate,
                              purpose: fuPurpose.trim(),
                            });
                            setFuPurpose("");
                          },
                          "Follow-up scheduled.",
                          selectedCase.id,
                        );
                      }}
                    >
                      <div className="med-field">
                        <label className="med-label">Due Date</label>
                        <input className="med-input" type="date" value={fuDate} onChange={(e) => setFuDate(e.target.value)} required />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Purpose</label>
                        <input className="med-input" value={fuPurpose} onChange={(e) => setFuPurpose(e.target.value)} required />
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-secondary med-btn-sm" disabled={busy}>
                          Schedule Follow-up
                        </button>
                      </div>
                    </form>

                    {selectedCase.kind !== "safeguarding" ? (
                      <form
                        className="med-form-grid"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void runAction(
                            async () => {
                              await medicalApi.welfare.escalate(selectedCase.id, escalateReason.trim());
                              setEscalateReason("");
                              setSelectedCase(null);
                            },
                            "Case escalated to safeguarding team.",
                          );
                        }}
                      >
                        <div className="med-field med-field-full">
                          <label className="med-label">
                            <AlertTriangle size={13} style={{ display: "inline", marginRight: 4 }} aria-hidden />
                            Escalate to Safeguarding (transfers visibility to Safeguarding Officers)
                          </label>
                          <input
                            className="med-input"
                            value={escalateReason}
                            onChange={(e) => setEscalateReason(e.target.value)}
                            placeholder="Mandatory safeguarding reason (min 10 chars)"
                            minLength={10}
                            required
                          />
                        </div>
                        <div className="med-field-full">
                          <button type="submit" className="med-btn med-btn-danger med-btn-sm" disabled={busy || escalateReason.trim().length < 10}>
                            <ArrowUpRight size={14} aria-hidden />
                            Escalate to Safeguarding
                          </button>
                        </div>
                      </form>
                    ) : null}

                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          async () => {
                            await medicalApi.welfare.closeCase(selectedCase.id, {
                              note: closeNote.trim(),
                              expected_version: selectedCase.version,
                            });
                            setCloseNote("");
                          },
                          "Case closed.",
                          selectedCase.id,
                        );
                      }}
                    >
                      <div className="med-field med-field-full">
                        <label className="med-label">Close Case (requires all open follow-ups finished/cancelled)</label>
                        <input
                          className="med-input"
                          value={closeNote}
                          onChange={(e) => setCloseNote(e.target.value)}
                          placeholder="Closing summary note (min 10 chars)"
                          minLength={10}
                          required
                        />
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-primary med-btn-sm" disabled={busy || closeNote.trim().length < 10}>
                          <CheckCircle2 size={14} aria-hidden />
                          Close Case
                        </button>
                      </div>
                    </form>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}
