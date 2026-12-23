"use client";

import { useCallback, useEffect, useState } from "react";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  type WorkflowRun,
  type WorkflowRunDetail,
} from "../_lib/api";
import {
  WfAlert,
  WfBadge,
  WfEmptyState,
  WfKpiCard,
  WfLoadingBlock,
  WfModal,
  WfPageHeader,
  WfPanel,
  statusTone,
} from "../_components/WorkflowUI";

export default function DeadLettersConsole() {
  const [viewStatus, setViewStatus] = useState<"dead" | "failed">("dead");
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<WorkflowRunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [confirmModal, setConfirmModal] = useState<{ run: WorkflowRun; action: "retry" | "discard" } | null>(null);
  const [reason, setReason] = useState("");

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await workflowApi.listRuns({ status: viewStatus, limit: 100 });
      const list = Array.isArray(res.items) ? res.items : [];
      setRuns(list);
      if (list.length > 0 && !list.some((r) => r.id === selectedId)) {
        const first = list[0];
        if (first) setSelectedId(first.id);
      } else if (list.length === 0) {
        setSelectedId("");
        setDetail(null);
      }
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setLoading(false);
    }
  }, [viewStatus, selectedId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadQueue]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void workflowApi
      .getRun(selectedId)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e) => {
        if (!cancelled) setError(formatWorkflowError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function handleConfirm() {
    if (!confirmModal) return;
    if (reason.trim().length < 3) {
      setError("A mandatory audit reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (confirmModal.action === "retry") {
        const updated = await workflowApi.retryRun(confirmModal.run.id, reason.trim());
        setNotice(
          `Backend confirmed requeue for run ${shortId(updated.id)} (requeue #${updated.requeues}; resulting status: ${updated.status}).`,
        );
      } else {
        const updated = await workflowApi.discardRun(confirmModal.run.id, reason.trim());
        setNotice(`Dead-letter run ${shortId(updated.id)} permanently discarded (status: ${updated.status}).`);
      }
      setConfirmModal(null);
      setReason("");
      await loadQueue();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  const exhaustedCount = runs.filter((r) => r.requeues >= 5).length;

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Dead-Letter Recovery & Governance"
        title="Dead-Letter Console"
        description="Inspect exhausted and failed workflow runs, examine step-level failure causes and retry counts, requeue recoverable runs (up to 5 requeues), or permanently discard unrecoverable jobs with a mandatory audit reason."
        actions={
          <div className="wf-tabs">
            <button type="button" className="wf-tab" data-active={viewStatus === "dead"} onClick={() => setViewStatus("dead")}>
              Dead Letters
            </button>
            <button type="button" className="wf-tab" data-active={viewStatus === "failed"} onClick={() => setViewStatus("failed")}>
              Failed Runs
            </button>
          </div>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Dead-letter operation failed">
          {error}
        </WfAlert>
      ) : null}
      {notice ? (
        <WfAlert tone="ok" title="Backend confirmed">
          {notice}
        </WfAlert>
      ) : null}

      <div className="wf-kpi-grid">
        <WfKpiCard
          label={viewStatus === "dead" ? "Dead-Letter Jobs" : "Failed Runs"}
          value={runs.length}
          sub="Visible under your M28 campus scope"
          accent={runs.length > 0 ? "danger" : "ok"}
        />
        <WfKpiCard
          label="Requeue-Cap Exhausted"
          value={exhaustedCount}
          sub="Reached 5/5 requeues — discard required"
          accent={exhaustedCount > 0 ? "warn" : "navy"}
        />
      </div>

      {loading ? (
        <WfLoadingBlock />
      ) : (
        <div className="wf-grid-split">
          <WfPanel
            title={viewStatus === "dead" ? "Dead-Letter Queue" : "Failed Workflow Runs"}
            subtitle="Select a job to inspect step retry history before requeuing or discarding."
          >
            {runs.length === 0 ? (
              <WfEmptyState
                title={`No ${viewStatus === "dead" ? "dead-letter" : "failed"} jobs`}
                description="All workflow runs in your scope are healthy."
              />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th>Workflow & Run</th>
                      <th>Failure Reason</th>
                      <th className="wf-tabular">Requeues</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => (
                      <tr
                        key={r.id}
                        data-selected={selectedId === r.id}
                        style={{ cursor: "pointer" }}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--wf-navy)" }}>{r.definition}</div>
                          <div className="wf-mono" style={{ color: "var(--wf-muted)" }}>
                            {shortId(r.id)} · {formatIstDateTime(r.finished_at ?? r.started_at)}
                          </div>
                        </td>
                        <td style={{ fontSize: "0.78rem", color: "var(--wf-danger)", maxWidth: "240px" }}>
                          {r.error || "Exhausted step retries"}
                        </td>
                        <td className="wf-tabular">
                          <WfBadge tone={r.requeues >= 5 ? "danger" : "warn"}>{r.requeues} / 5</WfBadge>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="wf-btn wf-btn-primary wf-btn-sm"
                              disabled={r.requeues >= 5 || busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmModal({ run: r, action: "retry" });
                                setReason("");
                              }}
                            >
                              Requeue
                            </button>
                            {r.status === "dead" ? (
                              <button
                                type="button"
                                className="wf-btn wf-btn-danger wf-btn-sm"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmModal({ run: r, action: "discard" });
                                  setReason("");
                                }}
                              >
                                Discard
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
          </WfPanel>

          <WfPanel
            title={detail ? `Failure Diagnostics · ${detail.definition}` : "Step Failure & Retry History"}
            subtitle="Completed steps are preserved and never re-executed on requeue."
          >
            {!detail ? (
              <WfEmptyState title="No job selected" description="Select a dead-letter or failed run to view step errors." />
            ) : (
              <div className="wf-timeline">
                {detail.steps.map((st) => (
                  <div key={st.id} className="wf-timeline-item" data-status={st.status}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="wf-mono" style={{ fontWeight: 700 }}>
                        {st.step} ({st.kind})
                      </span>
                      <WfBadge tone={statusTone(st.status)}>{st.status}</WfBadge>
                    </div>
                    <div className="wf-tabular" style={{ fontSize: "0.74rem", color: "var(--wf-muted)", marginTop: "0.2rem" }}>
                      Attempts: {st.attempt} / {st.max_attempts} · Finished: {formatIstDateTime(st.finished_at)}
                    </div>
                    {st.error ? (
                      <div style={{ fontSize: "0.78rem", color: "var(--wf-danger)", marginTop: "0.25rem" }}>{st.error}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </WfPanel>
        </div>
      )}

      <WfModal
        open={Boolean(confirmModal)}
        title={
          confirmModal?.action === "discard"
            ? `Permanently Discard Dead Letter · ${confirmModal.run.definition}`
            : `Requeue Failed Run · ${confirmModal?.run.definition ?? ""}`
        }
        onClose={() => setConfirmModal(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setConfirmModal(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={confirmModal?.action === "discard" ? "wf-btn wf-btn-danger" : "wf-btn wf-btn-primary"}
              disabled={busy}
              onClick={() => void handleConfirm()}
            >
              {busy ? "Processing..." : confirmModal?.action === "discard" ? "Confirm Discard" : "Confirm Requeue"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.84rem", color: "var(--wf-ink-2)" }}>
          {confirmModal?.action === "discard"
            ? "This destructive action closes the dead-lettered run permanently as cancelled and writes an immutable dead_letter audit event."
            : "Requeuing resets only failed steps (finished steps are not repeated) and increments the run's requeue counter."}
        </p>
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-dl-reason">
            {confirmModal?.action === "discard" ? "Discard Reason (mandatory, min 3 chars)" : "Requeue Reason (mandatory, min 3 chars)"}
          </label>
          <textarea
            id="wf-dl-reason"
            className="wf-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              confirmModal?.action === "discard"
                ? "e.g. Source record was superseded; automation no longer applicable."
                : "e.g. Approver role restored; safe to retry failed step."
            }
          />
        </div>
      </WfModal>
    </div>
  );
}
