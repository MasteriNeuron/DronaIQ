"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  type CmpAssessment,
  type CmpAssessmentItem,
  type CmpDuty,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function AssessmentWorkspacePage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [assessments, setAssessments] = useState<CmpAssessment[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<CmpAssessment | null>(null);

  // Active item response / review / assign
  const [activeItem, setActiveItem] = useState<CmpAssessmentItem | null>(null);
  const [mode, setMode] = useState<"respond" | "review" | "assign" | null>(null);
  const [score, setScore] = useState("");
  const [responseComment, setResponseComment] = useState("");
  const [notApplicable, setNotApplicable] = useState(false);
  const [naReason, setNaReason] = useState("");
  const [reviewDecision, setReviewDecision] = useState<"accept" | "return">("accept");
  const [reviewComment, setReviewComment] = useState("");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignDept, setAssignDept] = useState("");

  // Campaign comment & approval
  const [commentBody, setCommentBody] = useState("");
  const [approveStatement, setApproveStatement] = useState("");
  const [campusSignoffStmt, setCampusSignoffStmt] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(duties);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, list] = await Promise.all([
        cmpApi.myDuties().catch(() => [] as CmpDuty[]),
        cmpApi.assessments(),
      ]);
      setDuties(myDuties);
      setAssessments(list);
      if (!selectedId) {
        const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const fromUrl = params?.get("id");
        const first = list[0];
        if (fromUrl) setSelectedId(fromUrl);
        else if (first) setSelectedId(first.id);
      }
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load assessments.");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      return;
    }
    try {
      const a = await cmpApi.assessment(id);
      setDetail(a);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load assessment workspace.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  async function handleRespond(e: React.FormEvent) {
    e.preventDefault();
    if (!activeItem || !detail) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.respondItem(activeItem.id, {
        score: !notApplicable && score !== "" ? Number(score) : undefined,
        comment: responseComment.trim() || undefined,
        not_applicable: notApplicable || undefined,
        na_reason: notApplicable ? naReason.trim() : undefined,
        expected_version: activeItem.version,
      });
      setNotice(`Response saved for criterion ${activeItem.code}.`);
      setActiveItem(null);
      setMode(null);
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not save response.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeItem || !detail) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.reviewItem(activeItem.id, {
        decision: reviewDecision,
        comment: reviewComment.trim() || undefined,
        expected_version: activeItem.version,
      });
      setNotice(`Criterion ${activeItem.code} ${reviewDecision === "accept" ? "accepted" : "returned"} internally.`);
      setActiveItem(null);
      setMode(null);
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not review criterion.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeItem || !detail || !assignUserId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.assignItem(activeItem.id, {
        user_id: assignUserId.trim(),
        department: assignDept.trim() || undefined,
      });
      setNotice(`Criterion ${activeItem.code} assigned.`);
      setActiveItem(null);
      setMode(null);
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not assign criterion.");
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.completeAssessment(detail.id, detail.version);
      setNotice("Internal assessment marked completed. Items are now frozen pending sign-off and approval.");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not complete assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCampusSignoff(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || campusSignoffStmt.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.signoff({
        ref_type: "assessment",
        ref_id: detail.id,
        level: "campus",
        statement: campusSignoffStmt.trim(),
        campus_id: detail.campus_id ?? undefined,
      });
      setNotice("Campus internal sign-off recorded.");
      setCampusSignoffStmt("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record campus sign-off.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || approveStatement.trim().length < 5) {
      setError("Approval statement must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cmpApi.approveAssessment(detail.id, {
        statement: approveStatement.trim(),
        expected_version: detail.version,
      });
      setNotice("Internal assessment complete and approved internally (not an external accreditation decision).");
      setApproveStatement("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not approve assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || commentBody.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.commentAssessment(detail.id, { body: commentBody.trim() });
      setCommentBody("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not post comment.");
    } finally {
      setBusy(false);
    }
  }

  const items = detail?.items ?? [];
  const acceptedCount = items.filter((i) => i.status === "accepted").length;

  return (
    <div className="cmp-stack">
      <PageHero
        title="Internal Assessment Workspace"
        subtitle="Score criteria, review responses with maker-checker separation, verify approved evidence coverage, and record internal campus sign-off and approval."
        actions={
          <select
            className="cmp-select"
            aria-label="Select assessment campaign"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">Select assessment…</option>
            {assessments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} ({formatLabel(a.status)})
              </option>
            ))}
          </select>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {loading ? (
        <EmptyState message="Loading assessment workspace…" />
      ) : !detail ? (
        <EmptyState message="Select an assessment campaign above to open its criterion workspace." />
      ) : (
        <>
          <div className="cmp-kpi-grid">
            <KpiCard label="Status" value={formatLabel(detail.status)} note="Internal self-assessment" />
            <KpiCard label="Internal Score" value={detail.score_pct !== null && detail.score_pct !== undefined ? `${detail.score_pct}%` : "Pending"} note="Not an external accreditation" />
            <KpiCard label="Items Accepted" value={`${acceptedCount} / ${items.length}`} accent="success" />
            <KpiCard label="Sign-offs Recorded" value={(detail.signoffs ?? []).length} accent="gold" />
          </div>

          {activeItem && mode === "respond" ? (
            <GlassCard title={`Respond to Criterion: ${activeItem.code} — ${activeItem.title}`}>
              <form className="cmp-stack" onSubmit={(e) => void handleRespond(e)}>
                <div className="cmp-form-grid">
                  {!notApplicable ? (
                    <label className="cmp-field">
                      <span>Internal Score {activeItem.max_score ? `(0–${activeItem.max_score})` : ""}</span>
                      <input className="cmp-input" type="number" step="0.1" min="0" value={score} onChange={(e) => setScore(e.target.value)} />
                    </label>
                  ) : null}
                  <label className="cmp-field cmp-field-full">
                    <span>Self-Assessment Narrative / Evidence Note</span>
                    <textarea className="cmp-textarea" rows={3} value={responseComment} onChange={(e) => setResponseComment(e.target.value)} />
                  </label>
                </div>
                {!activeItem.mandatory ? (
                  <label className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={notApplicable} onChange={(e) => setNotApplicable(e.target.checked)} />
                    Mark Not Applicable (optional criteria only)
                  </label>
                ) : (
                  <p className="cmp-muted">This criterion is mandatory and cannot be marked Not Applicable.</p>
                )}
                {notApplicable ? (
                  <label className="cmp-field">
                    <span>Not Applicable Reason (min 5 chars) *</span>
                    <input className="cmp-input" value={naReason} onChange={(e) => setNaReason(e.target.value)} required />
                  </label>
                ) : null}
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Save Response</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => { setActiveItem(null); setMode(null); }}>Cancel</button>
                </div>
              </form>
            </GlassCard>
          ) : null}

          {activeItem && mode === "review" ? (
            <GlassCard title={`Independent Review: ${activeItem.code} — ${activeItem.title}`}>
              <form className="cmp-stack" onSubmit={(e) => void handleReviewItem(e)}>
                <p className="cmp-muted">Maker-checker: the reviewer cannot be the person who responded to this criterion.</p>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Decision</span>
                    <select className="cmp-select" value={reviewDecision} onChange={(e) => setReviewDecision(e.target.value as "accept" | "return")}>
                      <option value="accept">Accept Internally</option>
                      <option value="return">Return for Clarification</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Reviewer Comment (min 5 chars)</span>
                    <input className="cmp-input" value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
                  </label>
                </div>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Submit Review</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => { setActiveItem(null); setMode(null); }}>Cancel</button>
                </div>
              </form>
            </GlassCard>
          ) : null}

          {activeItem && mode === "assign" ? (
            <GlassCard title={`Assign Criterion: ${activeItem.code}`}>
              <form className="cmp-stack" onSubmit={(e) => void handleAssignItem(e)}>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Assignee Staff member *</span>
                    <PersonSelect kind="staff" idField="user" className="cmp-input" value={assignUserId} onChange={setAssignUserId} required />
                  </label>
                  <label className="cmp-field">
                    <span>Department (optional)</span>
                    <input className="cmp-input" value={assignDept} onChange={(e) => setAssignDept(e.target.value)} />
                  </label>
                </div>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Assign</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => { setActiveItem(null); setMode(null); }}>Cancel</button>
                </div>
              </form>
            </GlassCard>
          ) : null}

          <GlassCard
            title={`Criteria Items (${items.length})`}
            actions={
              detail.status === "open" && caps.canManageAssessments ? (
                <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy} onClick={() => void handleComplete()}>
                  Complete Assessment (Freeze Items)
                </button>
              ) : null
            }
          >
            {items.length === 0 ? (
              <EmptyState message="No assessment items visible in your scope for this campaign." />
            ) : (
              <div className="cmp-table-wrap">
                <table className="cmp-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Criterion</th>
                      <th>Assignee</th>
                      <th>Approved Evidence</th>
                      <th>Score</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td className="cmp-mono"><strong>{item.code}</strong></td>
                        <td>
                          <strong>{item.title}</strong>
                          {item.mandatory ? <span className="cmp-pill cmp-pill-gold ml-1.5">Mandatory</span> : null}
                          {item.comment ? <p className="cmp-muted">{item.comment}</p> : null}
                        </td>
                        <td className="cmp-mono">{formatShortId(item.assigned_to)}</td>
                        <td className="cmp-tabular">{item.evidence_approved_count ?? 0}</td>
                        <td className="cmp-tabular">
                          {item.not_applicable ? "N/A" : item.score !== null && item.score !== undefined ? `${item.score}${item.max_score ? ` / ${item.max_score}` : ""}` : "—"}
                        </td>
                        <td><StatusPill status={item.status} /></td>
                        <td>
                          {detail.status === "open" ? (
                            <div className="cmp-actions">
                              <button
                                type="button"
                                className="cmp-btn cmp-btn-secondary cmp-btn-sm"
                                onClick={() => {
                                  setActiveItem(item);
                                  setMode("respond");
                                  setScore(item.score !== null && item.score !== undefined ? String(item.score) : "");
                                  setResponseComment(item.comment ?? "");
                                  setNotApplicable(Boolean(item.not_applicable));
                                  setNaReason(item.na_reason ?? "");
                                }}
                              >
                                Respond
                              </button>
                              {caps.canReviewEvidence ? (
                                <button
                                  type="button"
                                  className="cmp-btn cmp-btn-primary cmp-btn-sm"
                                  onClick={() => {
                                    setActiveItem(item);
                                    setMode("review");
                                    setReviewComment("");
                                  }}
                                >
                                  Review
                                </button>
                              ) : null}
                              {caps.canManageAssessments ? (
                                <button
                                  type="button"
                                  className="cmp-btn cmp-btn-secondary cmp-btn-sm"
                                  onClick={() => {
                                    setActiveItem(item);
                                    setMode("assign");
                                    setAssignUserId(item.assigned_to ?? "");
                                    setAssignDept(item.assigned_department ?? "");
                                  }}
                                >
                                  Assign
                                </button>
                              ) : null}
                            </div>
                          ) : (
                            <span className="cmp-muted">Frozen</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          <div className="cmp-split">
            <GlassCard title="Internal Sign-off & Maker-Checker Approval">
              <div className="cmp-stack">
                {detail.status === "completed" && caps.canSignoff ? (
                  <form className="cmp-subpanel" onSubmit={(e) => void handleCampusSignoff(e)}>
                    <h3 className="cmp-subtitle">Step 1: Campus Sign-off</h3>
                    <input
                      className="cmp-input"
                      value={campusSignoffStmt}
                      onChange={(e) => setCampusSignoffStmt(e.target.value)}
                      placeholder="Campus coordinator / signatory statement (min 5 chars)"
                      required
                    />
                    <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                      Record Campus Sign-off
                    </button>
                  </form>
                ) : null}

                {detail.status === "completed" && caps.canApproveAssessments ? (
                  <form className="cmp-subpanel" onSubmit={(e) => void handleApprove(e)}>
                    <h3 className="cmp-subtitle">Step 2: Internal School Approval</h3>
                    <p className="cmp-muted">
                      Maker-checker: the approver cannot be the person who created or completed this assessment. Campus
                      sign-off must precede school approval where campus-scoped.
                    </p>
                    <input
                      className="cmp-input"
                      value={approveStatement}
                      onChange={(e) => setApproveStatement(e.target.value)}
                      placeholder="Internal approval statement (min 5 chars)"
                      required
                    />
                    <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                      Approve Internal Assessment
                    </button>
                  </form>
                ) : null}

                {(detail.signoffs ?? []).length > 0 ? (
                  <ul className="m-0 pl-[18px]">
                    {(detail.signoffs ?? []).map((s) => (
                      <li key={s.id}>
                        <strong>{formatLabel(s.level)}</strong> ({formatDateTime(s.created_at)}): {s.statement}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState message="No sign-offs recorded on this assessment yet." />
                )}
              </div>
            </GlassCard>

            <GlassCard title="Reviewer & Team Comments">
              <div className="cmp-stack">
                <form className="cmp-actions" onSubmit={(e) => void handlePostComment(e)}>
                  <input
                    className="cmp-input"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add observation or review comment…"
                  />
                  <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                    Post
                  </button>
                </form>
                {(detail.comments ?? []).length === 0 ? (
                  <EmptyState message="No comments yet." />
                ) : (
                  <ul className="m-0 pl-[18px]">
                    {(detail.comments ?? []).map((c) => (
                      <li key={c.id}>
                        <span className="cmp-muted">{formatDateTime(c.created_at)}</span> — {c.body}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
}
