"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  type WorkflowDefinition,
  type WorkflowRun,
  type WorkflowRunDetail,
  type RunStatus,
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

export default function ExecutionsConsole() {
  const searchParams = useSearchParams();
  const initialRunId = searchParams.get("runId") || "";

  const [definitions, setDefinitions] = useState<WorkflowDefinition[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedRunId, setSelectedRunId] = useState<string>(initialRunId);
  const [runDetail, setRunDetail] = useState<WorkflowRunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [defFilter, setDefFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | RunStatus>("");
  const [campusFilter, setCampusFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Action modal (cancel or retry)
  const [actionModal, setActionModal] = useState<{ run: WorkflowRun; kind: "cancel" | "retry" } | null>(null);
  const [actionReason, setActionReason] = useState("");

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [defs, res] = await Promise.all([
        workflowApi.listDefinitions(),
        workflowApi.listRuns({
          definition_id: defFilter || undefined,
          status: statusFilter || undefined,
          from: fromDate ? new Date(`${fromDate}T00:00:00+05:30`).toISOString() : undefined,
          to: toDate ? new Date(`${toDate}T23:59:59+05:30`).toISOString() : undefined,
          limit: 100,
        }),
      ]);
      setDefinitions(Array.isArray(defs) ? defs : []);
      setRuns(Array.isArray(res.items) ? res.items : []);
      setTotal(res.total ?? 0);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setLoading(false);
    }
  }, [defFilter, statusFilter, fromDate, toDate]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadRuns();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadRuns]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setRunDetail(null);
      return;
    }
    try {
      const detail = await workflowApi.getRun(id);
      setRunDetail(detail);
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }, []);

  useEffect(() => {
    if (!selectedRunId) return;
    const id = window.setTimeout(() => {
      void loadDetail(selectedRunId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedRunId, loadDetail]);

  const campusOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of runs) if (r.campus_id) s.add(r.campus_id);
    return Array.from(s);
  }, [runs]);

  const visibleRuns = useMemo(() => {
    if (!campusFilter) return runs;
    if (campusFilter === "__school_wide__") return runs.filter((r) => !r.campus_id);
    return runs.filter((r) => r.campus_id === campusFilter);
  }, [runs, campusFilter]);

  async function handleConfirmAction() {
    if (!actionModal) return;
    if (actionReason.trim().length < 3) {
      setError("A reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated =
        actionModal.kind === "cancel"
          ? await workflowApi.cancelRun(actionModal.run.id, actionReason.trim())
          : await workflowApi.retryRun(actionModal.run.id, actionReason.trim());
      setNotice(
        actionModal.kind === "cancel"
          ? `Run ${shortId(updated.id)} cancelled.`
          : `Run ${shortId(updated.id)} requeued and advanced (current backend status: ${updated.status}).`,
      );
      setActionModal(null);
      setActionReason("");
      await loadRuns();
      await loadDetail(updated.id);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Execution Telemetry & Step Trace"
        title="Execution Monitor"
        description="Inspect live and historical workflow runs, step-by-step execution attempts, retry schedules, linked approvals and tasks, and failure reasons."
        actions={
          <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => void loadRuns()}>
            Refresh
          </button>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Execution monitor error">
          {error}
        </WfAlert>
      ) : null}
      {notice ? (
        <WfAlert tone="ok" title="Run updated">
          {notice}
        </WfAlert>
      ) : null}

      <div className="wf-toolbar">
        <select
          className="wf-select wf-u-50"

          value={defFilter}
          onChange={(e) => setDefFilter(e.target.value)}
          aria-label="Filter by workflow"
>
          <option value="">All workflows</option>
          {definitions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.key})
            </option>
          ))}
        </select>
        <select
          className="wf-select wf-u-51"

          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | RunStatus)}
          aria-label="Filter by run status"
>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="waiting">Waiting</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="dead">Dead Letter</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select
          className="wf-select wf-u-1"

          value={campusFilter}
          onChange={(e) => setCampusFilter(e.target.value)}
          aria-label="Filter by campus"
>
          <option value="">All visible campuses</option>
          <option value="__school_wide__">School-wide</option>
          {campusOptions.map((c) => (
            <option key={c} value={c}>
              Campus {shortId(c)}
            </option>
          ))}
        </select>
        <input
          type="date"
          className="wf-input wf-u-51"

          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="From date"
 />
        <input
          type="date"
          className="wf-input wf-u-51"

          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="To date"
 />
      </div>

      {loading ? (
        <WfLoadingBlock />
      ) : (
        <div className="wf-grid-split">
          <WfPanel
            title={`Workflow Runs (${visibleRuns.length} shown of ${total})`}
            subtitle="Click any run row to inspect step-by-step execution details."
          >
            {visibleRuns.length === 0 ? (
              <WfEmptyState title="No runs match these filters" description="Adjust workflow, status, or date filters." />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th>Workflow & Run</th>
                      <th>Trigger</th>
                      <th>Status</th>
                      <th className="wf-tabular">Started (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRuns.map((r) => (
                      <tr
                        key={r.id}
                        data-selected={selectedRunId === r.id}
                        className="wf-u-42"
                        onClick={() => setSelectedRunId(r.id)}
                      >
                        <td>
                          <div className="wf-u-43">
                            {r.definition} {r.version ? `v${r.version}` : ""}
                          </div>
                          <div className="wf-mono wf-u-44">
                            {shortId(r.id)} {r.requeues > 0 ? `· ${r.requeues} requeue(s)` : ""}
                          </div>
                        </td>
                        <td>
                          <WfBadge tone="info">{r.trigger_type}</WfBadge>
                        </td>
                        <td>
                          <WfBadge tone={statusTone(r.status)}>{r.status}</WfBadge>
                        </td>
                        <td className="wf-tabular wf-u-52">
                          {formatIstDateTime(r.started_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </WfPanel>

          <WfPanel
            title={runDetail ? `Run Trace · ${runDetail.definition}` : "Step-by-Step Execution Trace"}
            subtitle={
              runDetail
                ? `Run ${shortId(runDetail.id)} · Trigger: ${runDetail.trigger_type} · Requeues: ${runDetail.requeues}`
                : "Select a run to inspect steps, retries, approvals, and tasks."
            }
            actions={
              runDetail ? (
                <>
                  {(runDetail.status === "pending" || runDetail.status === "waiting") ? (
                    <button
                      type="button"
                      className="wf-btn wf-btn-danger wf-btn-sm"
                      onClick={() => {
                        setActionModal({ run: runDetail, kind: "cancel" });
                        setActionReason("");
                      }}
                    >
                      Cancel Run
                    </button>
                  ) : null}
                  {(runDetail.status === "failed" || runDetail.status === "dead") ? (
                    <button
                      type="button"
                      className="wf-btn wf-btn-primary wf-btn-sm"
                      disabled={runDetail.requeues >= 5}
                      onClick={() => {
                        setActionModal({ run: runDetail, kind: "retry" });
                        setActionReason("");
                      }}
                    >
                      Retry ({runDetail.requeues}/5)
                    </button>
                  ) : null}
                </>
              ) : null
            }
          >
            {!runDetail ? (
              <WfEmptyState title="No run selected" description="Select a workflow run from the table to view its step trace." />
            ) : (
              <>
                {runDetail.error ? (
                  <WfAlert tone="danger" title="Recorded Failure Reason">
                    {runDetail.error}
                  </WfAlert>
                ) : null}

                <div className="wf-u-53">
                  Started: <strong className="wf-tabular">{formatIstDateTime(runDetail.started_at)}</strong> · Finished:{" "}
                  <strong className="wf-tabular">{formatIstDateTime(runDetail.finished_at)}</strong> · Outcome:{" "}
                  <WfBadge tone={statusTone(runDetail.outcome ?? runDetail.status)}>{runDetail.outcome ?? runDetail.status}</WfBadge>
                </div>

                <h3 className="wf-u-54">
                  Execution Steps ({runDetail.steps.length})
                </h3>
                <div className="wf-timeline wf-u-40">
                  {runDetail.steps.map((st) => (
                    <div key={st.id} className="wf-timeline-item" data-status={st.status}>
                      <div className="wf-u-37">
                        <div>
                          <span className="wf-mono wf-u-46">
                            {st.step}
                          </span>{" "}
                          <WfBadge tone="neutral">{st.kind}</WfBadge>
                        </div>
                        <WfBadge tone={statusTone(st.status)}>{st.status}</WfBadge>
                      </div>
                      <div className="wf-tabular wf-u-55">
                        Attempt {st.attempt} / {st.max_attempts} · Started {formatIstDateTime(st.created_at)}
                        {st.next_attempt_at ? ` · Next retry: ${formatIstDateTime(st.next_attempt_at)}` : ""}
                      </div>
                      {st.error ? (
                        <div className="wf-u-56">{st.error}</div>
                      ) : null}
                    </div>
                  ))}
                </div>

                {runDetail.approvals.length > 0 ? (
                  <>
                    <h3 className="wf-u-54">
                      Linked Approvals ({runDetail.approvals.length})
                    </h3>
                    <div className="wf-timeline wf-u-40">
                      {runDetail.approvals.map((ap) => (
                        <div key={ap.id} className="wf-timeline-item" data-status={ap.status}>
                          <div className="wf-u-57">
                            <strong>
                              Step {ap.step} (L{ap.level}/{ap.of})
                            </strong>
                            <WfBadge tone={statusTone(ap.status)}>{ap.status}</WfBadge>
                          </div>
                          {ap.decision_reason ? (
                            <div className="wf-u-58">
                              {ap.decision_reason}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}

                {runDetail.events.length > 0 ? (
                  <>
                    <h3 className="wf-u-54">
                      Run Audit Events ({runDetail.events.length})
                    </h3>
                    <div className="wf-timeline">
                      {runDetail.events.map((ev, idx) => (
                        <div key={`${ev.at}-${idx}`} className="wf-timeline-item">
                          <div className="wf-u-59">
                            <span className="wf-mono wf-u-46">
                              {ev.action}
                            </span>
                            <span className="wf-tabular wf-u-44">
                              {formatIstDateTime(ev.at)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            )}
          </WfPanel>
        </div>
      )}

      <WfModal
        open={Boolean(actionModal)}
        title={actionModal?.kind === "cancel" ? "Confirm Run Cancellation" : "Confirm Run Retry"}
        onClose={() => setActionModal(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setActionModal(null)}>
              Close
            </button>
            <button
              type="button"
              className={actionModal?.kind === "cancel" ? "wf-btn wf-btn-danger" : "wf-btn wf-btn-primary"}
              disabled={busy}
              onClick={() => void handleConfirmAction()}
            >
              {busy ? "Processing..." : actionModal?.kind === "cancel" ? "Cancel Run" : "Requeue & Retry"}
            </button>
          </>
        }
      >
        <p className="wf-u-60">
          {actionModal?.kind === "retry"
            ? "Finished steps are never repeated; only failed steps are requeued. Retry is confirmed only after the backend responds."
            : "Cancelling closes any pending approvals and open workflow tasks for this run."}
        </p>
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-exec-reason">
            Audit Reason (mandatory, min 3 characters)
          </label>
          <textarea
            id="wf-exec-reason"
            className="wf-textarea"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
          />
        </div>
      </WfModal>
    </div>
  );
}
