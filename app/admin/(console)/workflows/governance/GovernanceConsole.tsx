"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  type WorkflowDefinition,
  type WorkflowDefinitionDetail,
  type WorkflowVersionSummary,
  type WorkflowVersionDetail,
  type WorkflowPolicy,
  type WorkflowSlaPolicy,
  type StaffRole,
} from "../_lib/api";
import {
  WfAlert,
  WfBadge,
  WfEmptyState,
  WfLoadingBlock,
  WfModal,
  WfPageHeader,
  WfPanel,
  statusTone,
} from "../_components/WorkflowUI";

const ROLES: StaffRole[] = ["super_admin", "principal", "trustee", "admin_staff", "accountant", "teacher"];

export default function GovernanceConsole() {
  const searchParams = useSearchParams();
  const initialDefId = searchParams.get("definitionId") || "";

  const [tab, setTab] = useState<"versions" | "policy" | "sla">("versions");
  const [definitions, setDefinitions] = useState<WorkflowDefinition[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialDefId);
  const [detail, setDetail] = useState<WorkflowDefinitionDetail | null>(null);
  const [inspectedVersion, setInspectedVersion] = useState<WorkflowVersionDetail | null>(null);
  const [policy, setPolicy] = useState<WorkflowPolicy | null>(null);
  const [slaList, setSlaList] = useState<WorkflowSlaPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Version decision modal
  const [decisionTarget, setDecisionTarget] = useState<{ version: WorkflowVersionSummary; approve: boolean } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  // Definition status modal (suspend/resume/archive)
  const [statusModal, setStatusModal] = useState<{ action: "suspend" | "resume" | "archive" } | null>(null);
  const [statusReason, setStatusReason] = useState("");

  // Policy form
  const [polRequireApproval, setPolRequireApproval] = useState(true);
  const [polRetentionDays, setPolRetentionDays] = useState(365);
  const [polMaxAttempts, setPolMaxAttempts] = useState(3);

  // SLA form
  const [slaKey, setSlaKey] = useState("standard_approval");
  const [slaName, setSlaName] = useState("Standard Approval SLA");
  const [slaApplies, setSlaApplies] = useState<"approval" | "task">("approval");
  const [slaDue, setSlaDue] = useState(1440);
  const [slaRemind, setSlaRemind] = useState(120);
  const [slaEscAfter, setSlaEscAfter] = useState("60, 240");
  const [slaEscRole, setSlaEscRole] = useState<StaffRole>("principal");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [defs, pol, slas] = await Promise.all([
        workflowApi.listDefinitions(),
        workflowApi.getPolicy(),
        workflowApi.listSlaPolicies(),
      ]);
      const list = Array.isArray(defs) ? defs : [];
      setDefinitions(list);
      setPolicy(pol);
      setPolRequireApproval(pol.require_change_approval);
      setPolRetentionDays(pol.retention_days);
      setPolMaxAttempts(pol.max_attempts);
      setSlaList(Array.isArray(slas) ? slas : []);
      if (!selectedId && list.length > 0) {
        const targetDef = list.find((d) => d.open_version?.state === "submitted") ?? list[0];
        if (targetDef) setSelectedId(targetDef.id);
      }
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      setInspectedVersion(null);
      return;
    }
    try {
      const d = await workflowApi.getDefinition(id);
      setDetail(d);
      setInspectedVersion(null);
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const id = window.setTimeout(() => {
      void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedId, loadDetail]);

  const submittedDefs = useMemo(
    () => definitions.filter((d) => d.open_version?.state === "submitted"),
    [definitions],
  );

  async function handleInspectVersion(vid: string) {
    setError(null);
    try {
      const v = await workflowApi.getVersion(vid);
      setInspectedVersion(v);
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }

  async function handleSubmitDraft(vid: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await workflowApi.submitVersion(vid);
      setNotice(
        res.state === "published"
          ? "Version published immediately (school change-approval policy is off)."
          : "Version submitted for change approval. A different eligible administrator must decide.",
      );
      await loadAll();
      await loadDetail(selectedId);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideVersion() {
    if (!decisionTarget) return;
    if (!decisionTarget.approve && decisionNote.trim().length < 3) {
      setError("A rejection comment of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await workflowApi.decideVersion(decisionTarget.version.id, {
        approve: decisionTarget.approve,
        note: decisionNote.trim() || null,
      });
      setNotice(
        res.state === "published"
          ? `Version v${decisionTarget.version.version} approved and published live.`
          : `Version v${decisionTarget.version.version} rejected and returned to revision history.`,
      );
      setDecisionTarget(null);
      setDecisionNote("");
      await loadAll();
      await loadDetail(selectedId);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(fromVersionId: string, verNum: number) {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await workflowApi.createVersion(selectedId, { from_version: fromVersionId });
      setNotice(`Created rollback draft v${res.version} copied from v${verNum}. Submit it for approval to publish.`);
      await loadAll();
      await loadDetail(selectedId);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusAction() {
    if (!statusModal || !selectedId) return;
    if (statusReason.trim().length < 3) {
      setError("A reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await workflowApi.setDefinitionStatus(selectedId, {
        action: statusModal.action,
        reason: statusReason.trim(),
      });
      setNotice(`Workflow "${updated.name}" is now ${updated.status}.`);
      setStatusModal(null);
      setStatusReason("");
      await loadAll();
      await loadDetail(selectedId);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePolicy() {
    if (!policy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await workflowApi.updatePolicy({
        require_change_approval: polRequireApproval,
        retention_days: polRetentionDays,
        max_attempts: polMaxAttempts,
        expected_version: policy.version,
      });
      setPolicy(updated);
      setNotice(`Governance policy updated to version ${updated.version}.`);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSla() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const escalate_after = slaEscAfter
        .split(",")
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0);
      if (escalate_after.length < 1 || escalate_after.length > 3) {
        throw new Error("Provide 1 to 3 escalation minute thresholds separated by commas.");
      }
      await workflowApi.saveSlaPolicy({
        key: slaKey.trim(),
        name: slaName.trim(),
        applies_to: slaApplies,
        due_minutes: slaDue,
        remind_before: slaRemind,
        escalate_after,
        escalate_to: [slaEscRole],
        active: true,
      });
      setNotice(`Saved SLA policy "${slaKey}".`);
      await loadAll();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Change Control & Maker-Checker"
        title="Workflow Governance & Publishing"
        description="Review submitted workflow changes, enforce two-person maker-checker publishing, manage immutable version history and rollbacks, and configure school-wide SLA and retention policies."
        actions={
          <div className="wf-tabs" role="tablist">
            <button type="button" className="wf-tab" data-active={tab === "versions"} onClick={() => setTab("versions")}>
              Change Control ({submittedDefs.length})
            </button>
            <button type="button" className="wf-tab" data-active={tab === "policy"} onClick={() => setTab("policy")}>
              Governance Policy
            </button>
            <button type="button" className="wf-tab" data-active={tab === "sla"} onClick={() => setTab("sla")}>
              SLA Policies ({slaList.length})
            </button>
          </div>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Governance action blocked">
          {error}
        </WfAlert>
      ) : null}

      {notice ? (
        <WfAlert tone="ok" title="Governance updated">
          {notice}
        </WfAlert>
      ) : null}

      {loading ? (
        <WfLoadingBlock />
      ) : tab === "versions" ? (
        <>
          <WfAlert tone="info" title="Maker-Checker Separation Enforced in Database">
            Only an active <strong>principal</strong> or <strong>super_admin</strong> (with no narrowed designation) other than the version author may approve and publish a submitted workflow. Self-approval attempts are blocked with HTTP 403 and permanently recorded in the immutable security log.
          </WfAlert>

          <div className="wf-grid-split">
            <WfPanel
              title="Workflows & Pending Change Queue"
              subtitle="Select a workflow to inspect its immutable revision history and pending change approval."
            >
              {definitions.length === 0 ? (
                <WfEmptyState
                  title="No workflow definitions yet"
                  description="Create your first draft in the Workflow Builder."
                  action={
                    <Link href="/admin/workflows/builder" className="wf-btn wf-btn-primary">
                      Open Builder
                    </Link>
                  }
                />
              ) : (
                <div className="wf-table-wrap">
                  <table className="wf-table">
                    <thead>
                      <tr>
                        <th>Workflow</th>
                        <th>Published</th>
                        <th>Pending Change</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {definitions.map((d) => (
                        <tr
                          key={d.id}
                          data-selected={selectedId === d.id}
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedId(d.id)}
                        >
                          <td>
                            <div style={{ fontWeight: 700, color: "var(--wf-navy)" }}>{d.name}</div>
                            <div className="wf-mono" style={{ color: "var(--wf-muted)" }}>
                              {d.key}
                            </div>
                          </td>
                          <td>
                            {d.current_version ? (
                              <WfBadge tone="ok">v{d.current_version}</WfBadge>
                            ) : (
                              <WfBadge tone="neutral">None</WfBadge>
                            )}
                          </td>
                          <td>
                            {d.open_version ? (
                              <WfBadge tone={statusTone(d.open_version.state)}>
                                v{d.open_version.version} · {d.open_version.state}
                              </WfBadge>
                            ) : (
                              <span style={{ color: "var(--wf-muted)", fontSize: "0.78rem" }}>—</span>
                            )}
                          </td>
                          <td>
                            <WfBadge tone={statusTone(d.status)}>{d.status}</WfBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </WfPanel>

            <WfPanel
              title={detail ? `${detail.name} · Versions` : "Revision History"}
              subtitle={detail ? `Key: ${detail.key} · Status: ${detail.status}` : "Select a workflow on the left."}
              actions={
                detail ? (
                  <>
                    {detail.status === "active" ? (
                      <button
                        type="button"
                        className="wf-btn wf-btn-outline wf-btn-sm"
                        onClick={() => setStatusModal({ action: "suspend" })}
                      >
                        Pause
                      </button>
                    ) : null}
                    {detail.status === "suspended" && detail.current_version_id ? (
                      <button
                        type="button"
                        className="wf-btn wf-btn-ok wf-btn-sm"
                        onClick={() => setStatusModal({ action: "resume" })}
                      >
                        Resume
                      </button>
                    ) : null}
                    {detail.status !== "archived" ? (
                      <button
                        type="button"
                        className="wf-btn wf-btn-danger wf-btn-sm"
                        onClick={() => setStatusModal({ action: "archive" })}
                      >
                        Archive
                      </button>
                    ) : null}
                  </>
                ) : null
              }
            >
              {!detail ? (
                <WfEmptyState title="No workflow selected" description="Choose a workflow to manage versions and approvals." />
              ) : (
                <>
                  <div className="wf-timeline">
                    {detail.versions.map((v) => (
                      <div key={v.id} className="wf-timeline-item" data-status={v.state}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                          <strong>Version v{v.version}</strong>
                          <WfBadge tone={statusTone(v.state)}>{v.state}</WfBadge>
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--wf-muted)", marginTop: "0.3rem" }}>
                          Author (Requester): <span className="wf-mono">{shortId(v.author)}</span> · Run-As:{" "}
                          <span className="wf-mono">{shortId(v.run_as_user)}</span>
                        </div>
                        {v.decided_by ? (
                          <div style={{ fontSize: "0.76rem", color: "var(--wf-ink-2)", marginTop: "0.2rem" }}>
                            Decided by: <span className="wf-mono">{shortId(v.decided_by)}</span> on{" "}
                            <span className="wf-tabular">{formatIstDateTime(v.decided_at)}</span>
                            {v.decision_note ? ` — "${v.decision_note}"` : ""}
                          </div>
                        ) : null}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.55rem" }}>
                          <button
                            type="button"
                            className="wf-btn wf-btn-outline wf-btn-sm"
                            onClick={() => void handleInspectVersion(v.id)}
                          >
                            Inspect Spec
                          </button>
                          {v.state === "draft" ? (
                            <button
                              type="button"
                              className="wf-btn wf-btn-gold wf-btn-sm"
                              disabled={busy}
                              onClick={() => void handleSubmitDraft(v.id)}
                            >
                              Submit for Approval
                            </button>
                          ) : null}
                          {v.state === "submitted" ? (
                            <>
                              <button
                                type="button"
                                className="wf-btn wf-btn-ok wf-btn-sm"
                                disabled={busy}
                                onClick={() => {
                                  setDecisionTarget({ version: v, approve: true });
                                  setDecisionNote("");
                                }}
                              >
                                Approve & Publish
                              </button>
                              <button
                                type="button"
                                className="wf-btn wf-btn-danger wf-btn-sm"
                                disabled={busy}
                                onClick={() => {
                                  setDecisionTarget({ version: v, approve: false });
                                  setDecisionNote("");
                                }}
                              >
                                Reject
                              </button>
                            </>
                          ) : null}
                          {(v.state === "retired" || v.state === "published") && !detail.open_version && detail.status !== "archived" ? (
                            <button
                              type="button"
                              className="wf-btn wf-btn-outline wf-btn-sm"
                              disabled={busy}
                              onClick={() => void handleRollback(v.id, v.version)}
                            >
                              Copy as Rollback Draft
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  {inspectedVersion ? (
                    <div style={{ marginTop: "1rem" }}>
                      <div className="wf-label" style={{ marginBottom: "0.35rem" }}>
                        Immutable Spec Snapshot · v{inspectedVersion.version} ({inspectedVersion.state})
                      </div>
                      <pre className="wf-code-box">{JSON.stringify(inspectedVersion.spec, null, 2)}</pre>
                    </div>
                  ) : null}
                </>
              )}
            </WfPanel>
          </div>
        </>
      ) : tab === "policy" ? (
        <WfPanel
          title="School Workflow Governance Policy"
          subtitle={`Optimistic concurrency version: ${policy?.version ?? 1}. Switching off change approval requires super_admin authority.`}
        >
          <div className="wf-form-grid">
            <div className="wf-field wf-field-full">
              <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 600, fontSize: "0.86rem" }}>
                <input
                  type="checkbox"
                  checked={polRequireApproval}
                  onChange={(e) => setPolRequireApproval(e.target.checked)}
                />
                Require two-person maker-checker change approval before publishing workflow versions
              </label>
              <span className="wf-hint">
                Only a super_admin may disable this safeguard; principals are refused with HTTP 403.
              </span>
            </div>
            <div className="wf-field">
              <label className="wf-label" htmlFor="wf-pol-ret">
                Run History Retention (90–3,650 days)
              </label>
              <input
                id="wf-pol-ret"
                type="number"
                min={90}
                max={3650}
                className="wf-input wf-tabular"
                value={polRetentionDays}
                onChange={(e) => setPolRetentionDays(Number(e.target.value))}
              />
              <span className="wf-hint">The audit event log (wf_events) is immutable and never purged.</span>
            </div>
            <div className="wf-field">
              <label className="wf-label" htmlFor="wf-pol-att">
                Default Step Max Attempts (1–10)
              </label>
              <input
                id="wf-pol-att"
                type="number"
                min={1}
                max={10}
                className="wf-input wf-tabular"
                value={polMaxAttempts}
                onChange={(e) => setPolMaxAttempts(Number(e.target.value))}
              />
            </div>
            <div className="wf-field wf-field-full">
              <button type="button" className="wf-btn wf-btn-primary" onClick={() => void handleSavePolicy()} disabled={busy}>
                {busy ? "Saving Policy..." : "Save Governance Policy"}
              </button>
            </div>
          </div>
        </WfPanel>
      ) : (
        <div className="wf-grid-2">
          <WfPanel title="Active SLA Policies" subtitle="Escalation ladders for approvals and tasks.">
            {slaList.length === 0 ? (
              <WfEmptyState title="No custom SLA policies" description="Create an SLA policy on the right." />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th>Policy</th>
                      <th>Applies To</th>
                      <th className="wf-tabular">Due / Remind</th>
                      <th>Escalation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slaList.map((s) => (
                      <tr key={s.key}>
                        <td>
                          <strong>{s.name}</strong>
                          <div className="wf-mono" style={{ color: "var(--wf-muted)" }}>
                            {s.key}
                          </div>
                        </td>
                        <td>
                          <WfBadge tone="info">{s.applies_to}</WfBadge>
                        </td>
                        <td className="wf-tabular">
                          {s.due_minutes}m / -{s.remind_before_minutes}m
                        </td>
                        <td style={{ fontSize: "0.78rem" }}>
                          After {(s.escalate_after_minutes ?? []).join(", ")}m → {(s.escalate_to_roles ?? []).join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </WfPanel>

          <WfPanel title="Create / Update SLA Policy" subtitle="Define due windows, reminders, and fallback escalation roles.">
            <div className="wf-form-grid">
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-key">
                  Key
                </label>
                <input id="wf-sla-key" className="wf-input wf-mono" value={slaKey} onChange={(e) => setSlaKey(e.target.value)} />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-name">
                  Name
                </label>
                <input id="wf-sla-name" className="wf-input" value={slaName} onChange={(e) => setSlaName(e.target.value)} />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-app">
                  Applies To
                </label>
                <select
                  id="wf-sla-app"
                  className="wf-select"
                  value={slaApplies}
                  onChange={(e) => setSlaApplies(e.target.value as "approval" | "task")}
                >
                  <option value="approval">Approval</option>
                  <option value="task">Task</option>
                </select>
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-due">
                  Due Minutes
                </label>
                <input
                  id="wf-sla-due"
                  type="number"
                  min={5}
                  max={525600}
                  className="wf-input wf-tabular"
                  value={slaDue}
                  onChange={(e) => setSlaDue(Number(e.target.value))}
                />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-rem">
                  Remind Before (minutes)
                </label>
                <input
                  id="wf-sla-rem"
                  type="number"
                  min={0}
                  max={43200}
                  className="wf-input wf-tabular"
                  value={slaRemind}
                  onChange={(e) => setSlaRemind(Number(e.target.value))}
                />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-sla-role">
                  Escalate To Role
                </label>
                <select
                  id="wf-sla-role"
                  className="wf-select"
                  value={slaEscRole}
                  onChange={(e) => setSlaEscRole(e.target.value as StaffRole)}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="wf-field wf-field-full">
                <label className="wf-label" htmlFor="wf-sla-after">
                  Escalate After Minutes (1–3 comma-separated values)
                </label>
                <input
                  id="wf-sla-after"
                  className="wf-input wf-mono"
                  value={slaEscAfter}
                  onChange={(e) => setSlaEscAfter(e.target.value)}
                />
              </div>
              <div className="wf-field wf-field-full">
                <button type="button" className="wf-btn wf-btn-primary" onClick={() => void handleSaveSla()} disabled={busy}>
                  Save SLA Policy
                </button>
              </div>
            </div>
          </WfPanel>
        </div>
      )}

      {/* Version Approve/Reject Modal */}
      <WfModal
        open={Boolean(decisionTarget)}
        title={
          decisionTarget?.approve
            ? `Approve & Publish v${decisionTarget.version.version}`
            : `Reject v${decisionTarget?.version.version ?? ""}`
        }
        onClose={() => setDecisionTarget(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setDecisionTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={decisionTarget?.approve ? "wf-btn wf-btn-ok" : "wf-btn wf-btn-danger"}
              disabled={busy}
              onClick={() => void handleDecideVersion()}
            >
              {busy ? "Recording..." : decisionTarget?.approve ? "Confirm Approval" : "Confirm Rejection"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.84rem", color: "var(--wf-ink-2)" }}>
          Requester (Author): <span className="wf-mono">{decisionTarget?.version.author}</span>. The backend verifies you are a different eligible administrator with sufficient role rank.
        </p>
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-dec-note">
            {decisionTarget?.approve ? "Approval Note (optional)" : "Rejection Comment (mandatory, min 3 characters)"}
          </label>
          <textarea
            id="wf-dec-note"
            className="wf-textarea"
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder={decisionTarget?.approve ? "Reviewed trigger, actions, and approver roles." : "Explain what must be corrected before resubmission."}
          />
        </div>
      </WfModal>

      {/* Lifecycle Status Modal */}
      <WfModal
        open={Boolean(statusModal)}
        title={`Confirm ${statusModal?.action ?? ""} workflow`}
        onClose={() => setStatusModal(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setStatusModal(null)}>
              Cancel
            </button>
            <button type="button" className="wf-btn wf-btn-danger" disabled={busy} onClick={() => void handleStatusAction()}>
              Confirm {statusModal?.action}
            </button>
          </>
        }
      >
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-status-reason">
            Audit Reason (mandatory, min 3 characters)
          </label>
          <textarea
            id="wf-status-reason"
            className="wf-textarea"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            placeholder="Recorded permanently in the workflow governance audit log."
          />
        </div>
      </WfModal>
    </div>
  );
}
