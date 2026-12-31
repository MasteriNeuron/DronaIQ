"use client";

import { CampusSelect } from "@/components/admin/CampusSelect";
import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  type CmpAction,
  type CmpDuty,
  type CmpFinding,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function FindingsAndCapaPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [findings, setFindings] = useState<CmpFinding[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CmpFinding | null>(null);

  // Create finding
  const [showCreate, setShowCreate] = useState(false);
  const [kind, setKind] = useState<"gap" | "non_conformity" | "audit_finding" | "observation">("non_conformity");
  const [severity, setSeverity] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [campusId, setCampusId] = useState("");
  const [department, setDepartment] = useState("");
  const [dueOn, setDueOn] = useState("");

  // Root cause
  const [rcMethod, setRcMethod] = useState<"five_whys" | "fishbone" | "process_review" | "other">("five_whys");
  const [rcBody, setRcBody] = useState("");

  // Create CAPA action
  const [actKind, setActKind] = useState<"corrective" | "preventive">("corrective");
  const [actTitle, setActTitle] = useState("");
  const [actOwnerId, setActOwnerId] = useState("");
  const [actTargetOn, setActTargetOn] = useState("");

  // Action progress / complete / verify
  const [activeAction, setActiveAction] = useState<CmpAction | null>(null);
  const [actMode, setActMode] = useState<"progress" | "complete" | "verify" | null>(null);
  const [actPercent, setActPercent] = useState("50");
  const [actNote, setActNote] = useState("");
  const [actEffectiveness, setActEffectiveness] = useState<"effective" | "partially_effective" | "ineffective">("effective");

  // Finding close / reopen
  const [closeNote, setCloseNote] = useState("");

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
        cmpApi.findings({
          status: statusFilter || undefined,
          severity: severityFilter || undefined,
        }),
      ]);
      setDuties(myDuties);
      setFindings(list);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load findings.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const f = await cmpApi.finding(id);
      setDetail(f);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load finding details.");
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
      if (!selectedId) setDetail(null);
      else void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  async function handleCreateFinding(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await cmpApi.createFinding({
        kind,
        severity,
        title: title.trim(),
        description: description.trim() || undefined,
        campus_id: campusId.trim() || undefined,
        department: department.trim() || undefined,
        due_on: dueOn || undefined,
        idempotency_key: makeCmpIdempotencyKey("fnd"),
      });
      setNotice(`Finding "${created.title}" recorded.`);
      setShowCreate(false);
      setTitle("");
      setDescription("");
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create finding.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddRootCause(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || rcBody.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.addRootCause(detail.id, { method: rcMethod, body: rcBody.trim() });
      setNotice("Root-cause analysis recorded (append-only).");
      setRcBody("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not add root cause.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAction(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !actTitle.trim() || !actOwnerId.trim() || !actTargetOn) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.createAction(detail.id, {
        kind: actKind,
        title: actTitle.trim(),
        owner_user_id: actOwnerId.trim(),
        target_on: actTargetOn,
      });
      setNotice("Corrective/preventive action created.");
      setActTitle("");
      setActOwnerId("");
      setActTargetOn("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create action.");
    } finally {
      setBusy(false);
    }
  }

  async function handleActionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAction || !detail || !actMode) return;
    setBusy(true);
    setError(null);
    try {
      if (actMode === "progress") {
        await cmpApi.actionProgress(activeAction.id, {
          percent: Number(actPercent),
          note: actNote.trim() || undefined,
          expected_version: activeAction.version,
        });
        setNotice("Action progress updated.");
      } else if (actMode === "complete") {
        await cmpApi.actionComplete(activeAction.id, {
          note: actNote.trim(),
          expected_version: activeAction.version,
        });
        setNotice("Action marked completed — awaiting independent verification.");
      } else if (actMode === "verify") {
        await cmpApi.actionVerify(activeAction.id, {
          effectiveness: actEffectiveness,
          note: actNote.trim(),
          expected_version: activeAction.version,
        });
        setNotice(`Action verified internally as ${formatLabel(actEffectiveness)}.`);
      }
      setActiveAction(null);
      setActMode(null);
      setActNote("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not update action.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseOrReopen(action: "close" | "reopen") {
    if (!detail || closeNote.trim().length < 5) {
      setError("Enter a closure or reopening note of at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (action === "close") {
        await cmpApi.closeFinding(detail.id, { note: closeNote.trim(), expected_version: detail.version });
        setNotice("Finding closed internally.");
      } else {
        await cmpApi.reopenFinding(detail.id, closeNote.trim());
        setNotice("Finding reopened.");
      }
      setCloseNote("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : `Could not ${action} finding.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmp-stack">
      <PageHero
        title="Findings & Corrective Actions (CAPA)"
        subtitle="Track non-conformities, audit findings, observations, root-cause analyses, corrective/preventive action plans, and independent maker-checker verification."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadList()} disabled={loading}>
              Refresh
            </button>
            {caps.canWriteFindings ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ Raise Finding"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Total Findings" value={findings.length} />
        <KpiCard label="Critical / High" value={findings.filter((f) => f.severity === "critical" || f.severity === "high").length} accent="danger" />
        <KpiCard label="Open / In Progress" value={findings.filter((f) => f.status !== "closed").length} accent="gold" />
        <KpiCard label="Closed" value={findings.filter((f) => f.status === "closed").length} accent="success" />
      </div>

      {showCreate && caps.canWriteFindings ? (
        <GlassCard title="Raise Compliance Finding">
          <form className="cmp-stack" onSubmit={(e) => void handleCreateFinding(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Kind</span>
                <select className="cmp-select" value={kind} onChange={(e) => setKind(e.target.value as "gap" | "non_conformity" | "audit_finding" | "observation")}>
                  <option value="non_conformity">Non-Conformity</option>
                  <option value="gap">Evidence Gap</option>
                  <option value="audit_finding">Audit Finding</option>
                  <option value="observation">Observation</option>
                </select>
              </label>
              <label className="cmp-field">
                <span>Severity</span>
                <select className="cmp-select" value={severity} onChange={(e) => setSeverity(e.target.value as "low" | "medium" | "high" | "critical")}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label className="cmp-field">
                <span>Title *</span>
                <input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Due Date</span>
                <input className="cmp-input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Campus (optional)</span>
                <CampusSelect className="cmp-input" value={campusId} onChange={setCampusId} />
              </label>
              <label className="cmp-field">
                <span>Department</span>
                <input className="cmp-input" value={department} onChange={(e) => setDepartment(e.target.value)} />
              </label>
              <label className="cmp-field cmp-field-full">
                <span>Description</span>
                <textarea className="cmp-textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>Save Finding</button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Findings Register"
        actions={
          <div className="cmp-actions">
            <select className="cmp-select" aria-label="Filter findings by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="verification">Verification</option>
              <option value="closed">Closed</option>
            </select>
            <select className="cmp-select" aria-label="Filter findings by severity" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
              <option value="">All Severities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading findings…" />
        ) : findings.length === 0 ? (
          <EmptyState message="No findings match your current filters." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Title</th>
                  <th>Kind</th>
                  <th>Severity</th>
                  <th>Due / Escalation</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f) => (
                  <tr key={f.id} className={selectedId === f.id ? "cmp-row-selected" : undefined}>
                    <td className="cmp-mono">{f.finding_no ?? formatShortId(f.id)}</td>
                    <td><strong>{f.title}</strong></td>
                    <td>{formatLabel(f.kind)}</td>
                    <td><StatusPill status={f.severity} /></td>
                    <td className="cmp-tabular">
                      {f.due_on ?? "—"}
                      {f.escalation_level ? ` · L${f.escalation_level}` : ""}
                    </td>
                    <td><StatusPill status={f.status} /></td>
                    <td>
                      <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setSelectedId(f.id)}>
                        {selectedId === f.id ? "Viewing" : "Inspect"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {detail ? (
        <GlassCard title={`Finding Detail: ${detail.title}`}>
          <div className="cmp-stack">
            <Banner
              kind="info"
              message="Maker-checker enforcement: a corrective action cannot be verified by its owner, completer, or creator. Non-observation findings require at least one verified action before closure by someone other than the finding owner."
            />

            <div className="cmp-split">
              <form className="cmp-subpanel" onSubmit={(e) => void handleAddRootCause(e)}>
                <h3 className="cmp-subtitle">Root-Cause Analysis (Append-Only)</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Method</span>
                    <select className="cmp-select" value={rcMethod} onChange={(e) => setRcMethod(e.target.value as "five_whys" | "fishbone" | "process_review" | "other")}>
                      <option value="five_whys">Five Whys</option>
                      <option value="fishbone">Fishbone</option>
                      <option value="process_review">Process Review</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="cmp-field cmp-field-full">
                    <span>Root Cause (min 5 chars) *</span>
                    <textarea className="cmp-textarea" rows={2} value={rcBody} onChange={(e) => setRcBody(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy || detail.status === "closed"}>
                  Record Root Cause
                </button>
                {(detail.root_causes ?? []).length > 0 ? (
                  <ul className="m-0 pl-[18px]">
                    {(detail.root_causes ?? []).map((r) => (
                      <li key={r.id}>
                        <strong>{formatLabel(r.method)}</strong> ({formatDateTime(r.created_at)}): {r.body}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </form>

              <form className="cmp-subpanel" onSubmit={(e) => void handleCreateAction(e)}>
                <h3 className="cmp-subtitle">Add Corrective / Preventive Action</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Kind</span>
                    <select className="cmp-select" value={actKind} onChange={(e) => setActKind(e.target.value as "corrective" | "preventive")}>
                      <option value="corrective">Corrective</option>
                      <option value="preventive">Preventive</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Title *</span>
                    <input className="cmp-input" value={actTitle} onChange={(e) => setActTitle(e.target.value)} required />
                  </label>
                  <label className="cmp-field">
                    <span>Owner Staff member *</span>
                    <PersonSelect kind="staff" idField="user" className="cmp-input" value={actOwnerId} onChange={setActOwnerId} required />
                  </label>
                  <label className="cmp-field">
                    <span>Target Date *</span>
                    <input className="cmp-input" type="date" value={actTargetOn} onChange={(e) => setActTargetOn(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy || detail.status === "closed"}>
                  Add Action
                </button>
              </form>
            </div>

            {activeAction && actMode ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleActionSubmit(e)}>
                <h3 className="cmp-subtitle">
                  {actMode === "progress" ? "Update Progress" : actMode === "complete" ? "Complete Action" : "Independent Verification"}: {activeAction.title}
                </h3>
                <div className="cmp-form-grid">
                  {actMode === "progress" ? (
                    <label className="cmp-field">
                      <span>Progress % (0–99)</span>
                      <input className="cmp-input" type="number" min="0" max="99" value={actPercent} onChange={(e) => setActPercent(e.target.value)} required />
                    </label>
                  ) : null}
                  {actMode === "verify" ? (
                    <label className="cmp-field">
                      <span>Effectiveness</span>
                      <select className="cmp-select" value={actEffectiveness} onChange={(e) => setActEffectiveness(e.target.value as "effective" | "partially_effective" | "ineffective")}>
                        <option value="effective">Effective</option>
                        <option value="partially_effective">Partially Effective</option>
                        <option value="ineffective">Ineffective</option>
                      </select>
                    </label>
                  ) : null}
                  <label className="cmp-field cmp-field-full">
                    <span>Note {actMode !== "progress" ? "(min 5 chars) *" : "(optional)"}</span>
                    <input className="cmp-input" value={actNote} onChange={(e) => setActNote(e.target.value)} required={actMode !== "progress"} />
                  </label>
                </div>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Save</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => { setActiveAction(null); setActMode(null); }}>Cancel</button>
                </div>
              </form>
            ) : null}

            {(detail.actions ?? []).length === 0 ? (
              <EmptyState message="No corrective or preventive actions attached to this finding yet." />
            ) : (
              <div className="cmp-table-wrap">
                <table className="cmp-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Owner</th>
                      <th>Target</th>
                      <th>Progress</th>
                      <th>Status</th>
                      <th>Controls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.actions ?? []).map((a) => (
                      <tr key={a.id}>
                        <td><strong>{a.title}</strong> ({formatLabel(a.kind)})</td>
                        <td className="cmp-mono">{formatShortId(a.owner_user_id)}</td>
                        <td className="cmp-tabular">{a.target_on}</td>
                        <td className="cmp-tabular">{a.percent ?? 0}%</td>
                        <td><StatusPill status={a.status} /></td>
                        <td>
                          <div className="cmp-actions">
                            {(a.status === "planned" || a.status === "in_progress") ? (
                              <>
                                <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => { setActiveAction(a); setActMode("progress"); }}>
                                  Progress
                                </button>
                                <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" onClick={() => { setActiveAction(a); setActMode("complete"); }}>
                                  Complete
                                </button>
                              </>
                            ) : null}
                            {a.status === "completed" && caps.canVerifyActionsOrCloseFindings ? (
                              <button type="button" className="cmp-btn cmp-btn-primary cmp-btn-sm" onClick={() => { setActiveAction(a); setActMode("verify"); }}>
                                Verify
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {caps.canVerifyActionsOrCloseFindings ? (
              <div className="cmp-subpanel">
                <h3 className="cmp-subtitle">Close or Reopen Finding</h3>
                <div className="cmp-actions">
                  <input
                    className="cmp-input"
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                    placeholder="Closure or reopening rationale (min 5 chars)"
                  />
                  {detail.status !== "closed" ? (
                    <button type="button" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy} onClick={() => void handleCloseOrReopen("close")}>
                      Close Finding
                    </button>
                  ) : (
                    <button type="button" className="cmp-btn cmp-btn-danger cmp-btn-sm" disabled={busy} onClick={() => void handleCloseOrReopen("reopen")}>
                      Reopen Finding
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
