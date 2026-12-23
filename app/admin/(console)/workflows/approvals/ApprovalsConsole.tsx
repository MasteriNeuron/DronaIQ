"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  WorkflowApiError,
  type WorkflowApproval,
  type WorkflowDelegation,
  type ApprovalStatus,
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

export default function ApprovalsConsole() {
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [statusFilter, setStatusFilter] = useState<"" | ApprovalStatus>("pending");
  const [approvals, setApprovals] = useState<WorkflowApproval[]>([]);
  const [delegations, setDelegations] = useState<WorkflowDelegation[]>([]);
  const [scopeNotice, setScopeNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Decision modal
  const [target, setTarget] = useState<{ approval: WorkflowApproval; approve: boolean } | null>(null);
  const [reason, setReason] = useState("");

  // Delegation modal
  const [showDelegateModal, setShowDelegateModal] = useState(false);
  const [delegateId, setDelegateId] = useState("");
  const [delegateDays, setDelegateDays] = useState(7);
  const [delegateCampusId, setDelegateCampusId] = useState("");
  const [delegateReason, setDelegateReason] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setScopeNotice(null);
    try {
      const list = await workflowApi.listApprovals({
        scope,
        status: statusFilter || undefined,
      });
      setApprovals(Array.isArray(list) ? list : []);
    } catch (e) {
      if (e instanceof WorkflowApiError && e.status === 403 && scope === "all") {
        setScopeNotice("School-wide approval visibility requires principal, super_admin, or admin_staff role. Showing your personal queue.");
        setScope("mine");
      } else {
        setError(formatWorkflowError(e));
      }
    }

    try {
      const dels = await workflowApi.listDelegations({ scope: "mine" });
      setDelegations(Array.isArray(dels) ? dels : []);
    } catch {
      setDelegations([]);
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  async function handleDecide() {
    if (!target) return;
    if (!target.approve && reason.trim().length < 3) {
      setError("A rejection reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await workflowApi.decideApproval(target.approval.id, {
        approve: target.approve,
        reason: reason.trim() || null,
      });
      setNotice(`Decision recorded: approval is now ${updated.status}.`);
      setTarget(null);
      setReason("");
      await loadAll();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDelegation() {
    if (!delegateId.trim() || delegateReason.trim().length < 3) {
      setError("Delegate user UUID and a reason (3+ chars) are required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const endsAt = new Date(Date.now() + Math.min(90, Math.max(1, delegateDays)) * 86400_000).toISOString();
      await workflowApi.createDelegation({
        delegate_id: delegateId.trim(),
        ends_at: endsAt,
        campus_id: delegateCampusId.trim() || null,
        reason: delegateReason.trim(),
      });
      setNotice("Approval delegation created. The delegate can decide on your behalf (never for their own requests).");
      setShowDelegateModal(false);
      setDelegateId("");
      setDelegateReason("");
      setDelegateCampusId("");
      await loadAll();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeDelegation(id: string) {
    setBusy(true);
    setError(null);
    try {
      await workflowApi.revokeDelegation(id);
      setNotice("Delegation revoked.");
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
        kicker="Module 29 · Maker-Checker Decisions"
        title="Approvals Inbox"
        description="Decide pending workflow approvals assigned to your role, user account, or active delegations. Expired approvals reject automatically and are never auto-approved."
        actions={
          <>
            <button type="button" className="wf-btn wf-btn-gold" onClick={() => setShowDelegateModal(true)}>
              + Delegate Approvals
            </button>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => void loadAll()}>
              Refresh
            </button>
          </>
        }
      />

      {scopeNotice ? <WfAlert tone="info">{scopeNotice}</WfAlert> : null}
      {error ? (
        <WfAlert tone="danger" title="Approval decision blocked">
          {error}
        </WfAlert>
      ) : null}
      {notice ? (
        <WfAlert tone="ok" title="Recorded">
          {notice}
        </WfAlert>
      ) : null}

      <div className="wf-toolbar">
        <div className="wf-tabs">
          <button type="button" className="wf-tab" data-active={scope === "mine"} onClick={() => setScope("mine")}>
            My Approvals & Delegations
          </button>
          <button type="button" className="wf-tab" data-active={scope === "all"} onClick={() => setScope("all")}>
            All School Approvals
          </button>
        </div>
        <select
          className="wf-select"
          style={{ width: "170px" }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | ApprovalStatus)}
          aria-label="Filter approval status"
        >
          <option value="pending">Pending only</option>
          <option value="">All statuses</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="expired">Expired (Auto-rejected)</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {loading ? (
        <WfLoadingBlock />
      ) : (
        <div className="wf-grid-split">
          <WfPanel
            title={`Approval Queue (${approvals.length})`}
            subtitle="Backend-computed eligibility (can_decide) reflects live role, campus scope, maker-checker, and delegation rules."
          >
            {approvals.length === 0 ? (
              <WfEmptyState
                title="No matching approvals"
                description="There are no approvals in this queue matching the selected filter."
              />
            ) : (
              <div className="wf-timeline">
                {approvals.map((ap) => (
                  <div key={ap.id} className="wf-timeline-item" data-status={ap.status}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                      <div>
                        <strong style={{ color: "var(--wf-navy)" }}>{ap.title || `Step ${ap.step}`}</strong>
                        <div style={{ fontSize: "0.75rem", color: "var(--wf-muted)", marginTop: "0.15rem" }}>
                          Level {ap.level} of {ap.of} ({ap.mode}) · Run{" "}
                          <Link href={`/admin/workflows/executions?runId=${encodeURIComponent(ap.run_id)}`} className="wf-mono">
                            {shortId(ap.run_id)}
                          </Link>{" "}
                          · Maker: <span className="wf-mono">{shortId(ap.maker_user_id)}</span>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                        <WfBadge tone={statusTone(ap.status)}>{ap.status}</WfBadge>
                        {ap.overdue ? <WfBadge tone="danger">Overdue</WfBadge> : null}
                        {ap.escalation_level > 0 ? <WfBadge tone="warn">Escalated L{ap.escalation_level}</WfBadge> : null}
                      </div>
                    </div>

                    {ap.subject && Object.keys(ap.subject).length > 0 ? (
                      <div style={{ marginTop: "0.45rem", fontSize: "0.78rem", color: "var(--wf-ink-2)" }}>
                        Context:{" "}
                        {Object.entries(ap.subject)
                          .map(([k, v]) => `${k}: ${String(v)}`)
                          .join(" · ")}
                      </div>
                    ) : null}

                    <div
                      className="wf-tabular"
                      style={{ fontSize: "0.74rem", color: "var(--wf-muted)", marginTop: "0.35rem" }}
                    >
                      Submitted: {formatIstDateTime(ap.created_at)} · Due: {formatIstDateTime(ap.due_at)}
                    </div>

                    {ap.assignees && ap.assignees.length > 0 ? (
                      <div style={{ marginTop: "0.45rem", fontSize: "0.74rem", color: "var(--wf-ink-2)" }}>
                        Assignees:{" "}
                        {ap.assignees.map((asg, i) => (
                          <span key={`${asg.user_id}-${i}`} style={{ marginRight: "0.5rem" }}>
                            <span className="wf-mono">{shortId(asg.user_id)}</span> ({asg.status}
                            {asg.on_behalf_of ? `, delegated for ${shortId(asg.on_behalf_of)}` : ""})
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {ap.decision_reason ? (
                      <div style={{ marginTop: "0.35rem", fontSize: "0.78rem", color: "var(--wf-ink-2)" }}>
                        Decision note: &ldquo;{ap.decision_reason}&rdquo;
                      </div>
                    ) : null}

                    <div style={{ marginTop: "0.6rem", display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      {ap.can_decide ? (
                        <>
                          <button
                            type="button"
                            className="wf-btn wf-btn-ok wf-btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setTarget({ approval: ap, approve: true });
                              setReason("");
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="wf-btn wf-btn-danger wf-btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setTarget({ approval: ap, approve: false });
                              setReason("");
                            }}
                          >
                            Reject
                          </button>
                        </>
                      ) : ap.status === "pending" ? (
                        <span style={{ fontSize: "0.76rem", color: "var(--wf-warn)" }}>
                          Read-only: you are either the maker of this request, not an assigned/delegated approver, or excluded from this level.
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </WfPanel>

          <WfPanel
            title="Approval Delegations"
            subtitle="Active and past delegations (maximum 90 days; makers can never act as delegates for their own requests)."
          >
            {delegations.length === 0 ? (
              <WfEmptyState
                title="No delegations configured"
                description="Delegate your approval authority temporarily when away."
              />
            ) : (
              <div className="wf-timeline">
                {delegations.map((dl) => (
                  <div key={dl.id} className="wf-timeline-item" data-status={dl.active ? "approved" : "cancelled"}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "0.8rem", fontWeight: 700 }}>
                        <span className="wf-mono">{shortId(dl.delegator_user_id)}</span> →{" "}
                        <span className="wf-mono">{shortId(dl.delegate_user_id)}</span>
                      </span>
                      <WfBadge tone={dl.active ? "ok" : "neutral"}>
                        {dl.revoked_at ? "Revoked" : dl.active ? "Active" : "Ended"}
                      </WfBadge>
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "var(--wf-ink-2)", marginTop: "0.25rem" }}>{dl.reason}</div>
                    <div className="wf-tabular" style={{ fontSize: "0.73rem", color: "var(--wf-muted)", marginTop: "0.2rem" }}>
                      Ends: {formatIstDateTime(dl.ends_at)} {dl.campus_id ? `· Campus ${shortId(dl.campus_id)}` : "· All campuses"}
                    </div>
                    {dl.active ? (
                      <div style={{ marginTop: "0.45rem" }}>
                        <button
                          type="button"
                          className="wf-btn wf-btn-outline wf-btn-sm"
                          disabled={busy}
                          onClick={() => void handleRevokeDelegation(dl.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </WfPanel>
        </div>
      )}

      {/* Approve / Reject Modal */}
      <WfModal
        open={Boolean(target)}
        title={target?.approve ? "Confirm Approval" : "Confirm Rejection"}
        onClose={() => setTarget(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={target?.approve ? "wf-btn wf-btn-ok" : "wf-btn wf-btn-danger"}
              disabled={busy}
              onClick={() => void handleDecide()}
            >
              {busy ? "Submitting..." : target?.approve ? "Approve" : "Reject"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.84rem" }}>
          <strong>{target?.approval.title || target?.approval.step}</strong> (Level {target?.approval.level} of {target?.approval.of})
        </p>
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-ap-reason">
            {target?.approve ? "Decision Note (optional)" : "Rejection Reason (mandatory, min 3 characters)"}
          </label>
          <textarea
            id="wf-ap-reason"
            className="wf-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </WfModal>

      {/* Delegate Modal */}
      <WfModal
        open={showDelegateModal}
        title="Delegate Approval Authority"
        onClose={() => setShowDelegateModal(false)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setShowDelegateModal(false)}>
              Cancel
            </button>
            <button type="button" className="wf-btn wf-btn-primary" disabled={busy} onClick={() => void handleCreateDelegation()}>
              Create Delegation
            </button>
          </>
        }
      >
        <div className="wf-form-grid">
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-del-uid">
              Delegate Staff User UUID *
            </label>
            <input
              id="wf-del-uid"
              className="wf-input wf-mono"
              value={delegateId}
              onChange={(e) => setDelegateId(e.target.value)}
              placeholder="Active staff member UUID"
            />
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-del-days">
              Duration (1–90 days)
            </label>
            <input
              id="wf-del-days"
              type="number"
              min={1}
              max={90}
              className="wf-input wf-tabular"
              value={delegateDays}
              onChange={(e) => setDelegateDays(Number(e.target.value))}
            />
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-del-camp">
              Campus UUID (optional)
            </label>
            <input
              id="wf-del-camp"
              className="wf-input wf-mono"
              value={delegateCampusId}
              onChange={(e) => setDelegateCampusId(e.target.value)}
              placeholder="Blank = all your campuses"
            />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-del-reason">
              Reason (mandatory, min 3 chars)
            </label>
            <input
              id="wf-del-reason"
              className="wf-input"
              value={delegateReason}
              onChange={(e) => setDelegateReason(e.target.value)}
              placeholder="e.g. Principal annual leave coverage"
            />
          </div>
        </div>
      </WfModal>
    </div>
  );
}
