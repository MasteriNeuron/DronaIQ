"use client";

import { useCallback, useEffect, useState } from "react";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  formatDurationMinutes,
  shortId,
  downloadCsv,
  WorkflowApiError,
  type WorkflowMetrics,
  type WorkflowGovernanceReport,
  type WorkflowEvent,
} from "../_lib/api";
import {
  WfAlert,
  WfBadge,
  WfEmptyState,
  WfKpiCard,
  WfLoadingBlock,
  WfPageHeader,
  WfPanel,
  statusTone,
} from "../_components/WorkflowUI";

export default function ReportsConsole() {
  const [days, setDays] = useState(30);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [metrics, setMetrics] = useState<WorkflowMetrics | null>(null);
  const [report, setReport] = useState<WorkflowGovernanceReport | null>(null);
  const [events, setEvents] = useState<WorkflowEvent[]>([]);
  const [restricted, setRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRestricted(false);
    try {
      const fromIso = new Date(Date.now() - days * 86400_000).toISOString();
      const toIso = new Date().toISOString();
      const [m, r, ev] = await Promise.all([
        workflowApi.getMetrics(days),
        workflowApi.getGovernanceReport({ from: fromIso, to: toIso }),
        workflowApi.listEvents({
          category: categoryFilter || undefined,
          from: fromIso,
          to: toIso,
          limit: 200,
        }),
      ]);
      setMetrics(m);
      setReport(r);
      setEvents(Array.isArray(ev) ? ev : []);
    } catch (e) {
      if (e instanceof WorkflowApiError && e.status === 403) {
        setRestricted(true);
      } else {
        setError(formatWorkflowError(e));
      }
    } finally {
      setLoading(false);
    }
  }, [days, categoryFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  function exportMetricsCsv() {
    if (!metrics) return;
    downloadCsv(
      `workflow-metrics-${days}d.csv`,
      ["Workflow Key", "Runs", "Completed", "Failed", "Dead Letters", "Avg Seconds", "Success Rate (%)"],
      metrics.by_workflow.map((w) => [
        w.key,
        w.runs,
        w.completed,
        w.failed,
        w.dead,
        w.avg_seconds ?? "",
        w.success_rate ?? "",
      ]),
    );
  }

  function exportAuditCsv() {
    downloadCsv(
      `workflow-audit-events-${days}d.csv`,
      ["Timestamp (IST)", "Category", "Action", "Actor User ID", "Actor Role", "Definition ID", "Run ID"],
      events.map((e) => [
        formatIstDateTime(e.at ?? e.occurred_at),
        e.category,
        e.action,
        e.actor_user_id ?? "",
        e.actor_role ?? "",
        e.definition_id ?? "",
        e.run_id ?? "",
      ]),
    );
  }

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Executive Governance & Compliance"
        title="Governance Reports & Audit Trail"
        description="Review workflow execution reliability, approval turnaround, SLA compliance, maker-checker blocks, dead-letter trends, and the immutable append-only governance event log."
        actions={
          <>
            <select
              className="wf-select"
              style={{ width: "135px" }}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              aria-label="Reporting window"
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={365}>Last 365 days</option>
            </select>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={exportMetricsCsv} disabled={!metrics}>
              Export Metrics CSV
            </button>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={exportAuditCsv} disabled={events.length === 0}>
              Export Audit CSV
            </button>
            <button type="button" className="wf-btn wf-btn-gold" onClick={() => window.print()}>
              Print Report
            </button>
          </>
        }
      />

      {restricted ? (
        <WfAlert tone="warn" title="School-wide administrator authority required">
          The M29 backend restricts school-wide metrics, governance reports, and the full immutable event log to school-wide administrators (principal or super_admin with no campus narrowing).
        </WfAlert>
      ) : null}

      {error ? (
        <WfAlert tone="danger" title="Report loading failed">
          {error}
        </WfAlert>
      ) : null}

      {loading ? (
        <WfLoadingBlock />
      ) : !restricted && metrics && report ? (
        <>
          <div className="wf-kpi-grid">
            <WfKpiCard
              label="Approval Turnaround"
              value={formatDurationMinutes(metrics.approvals.median_decision_minutes)}
              sub={`${metrics.approvals.approved} approved · ${metrics.approvals.rejected} rejected · ${metrics.approvals.expired} expired`}
              accent="navy"
            />
            <WfKpiCard
              label="Maker-Checker Blocks"
              value={report.changes.self_approval_blocked + report.approvals.self_approval_blocked}
              sub={`${report.approvals.not_eligible_blocked} ineligible blocked · ${report.approvals.delegated_decisions} delegated`}
              accent="gold"
            />
            <WfKpiCard
              label="Task Completion & SLA"
              value={`${metrics.tasks.completed} / ${metrics.tasks.created}`}
              sub={`${metrics.tasks.breached} breached · median ${formatDurationMinutes(metrics.tasks.median_completion_minutes)}`}
              accent={metrics.tasks.breached > 0 ? "danger" : "ok"}
            />
            <WfKpiCard
              label="SLA Escalations"
              value={report.sla.task_escalations + report.sla.approval_escalations}
              sub={`${report.sla.task_breaches} task breaches · ${report.sla.approval_escalations} approval escalations`}
              accent="warn"
            />
            <WfKpiCard
              label="Dead-Letter Trend"
              value={`${report.dead_letters.entered} in`}
              sub={`${report.dead_letters.requeued} requeued · ${report.dead_letters.discarded} discarded`}
              accent={report.dead_letters.entered > 0 ? "danger" : "ok"}
            />
          </div>

          <WfPanel
            title={`Workflow Execution Reliability (${days} days)`}
            subtitle={`Retention policy: run history kept ${report.retention.run_history_days} days; event log: ${report.retention.event_log}.`}
          >
            {metrics.by_workflow.length === 0 ? (
              <WfEmptyState title="No runs in this reporting window" description="Run metrics will appear once workflows execute." />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th>Workflow Key</th>
                      <th className="wf-tabular">Total Runs</th>
                      <th className="wf-tabular">Completed</th>
                      <th className="wf-tabular">Failed</th>
                      <th className="wf-tabular">Dead Letters</th>
                      <th className="wf-tabular">Avg Duration</th>
                      <th className="wf-tabular">Success Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.by_workflow.map((w) => (
                      <tr key={w.definition_id}>
                        <td className="wf-mono" style={{ fontWeight: 700, color: "var(--wf-navy)" }}>
                          {w.key}
                        </td>
                        <td className="wf-tabular">{w.runs}</td>
                        <td className="wf-tabular" style={{ color: "var(--wf-ok)" }}>
                          {w.completed}
                        </td>
                        <td className="wf-tabular" style={{ color: w.failed > 0 ? "var(--wf-danger)" : undefined }}>
                          {w.failed}
                        </td>
                        <td className="wf-tabular" style={{ color: w.dead > 0 ? "var(--wf-danger)" : undefined }}>
                          {w.dead}
                        </td>
                        <td className="wf-tabular">{w.avg_seconds !== null ? `${w.avg_seconds}s` : "—"}</td>
                        <td className="wf-tabular">
                          <WfBadge tone={(w.success_rate ?? 0) >= 95 ? "ok" : (w.success_rate ?? 0) >= 75 ? "warn" : "danger"}>
                            {w.success_rate !== null ? `${w.success_rate}%` : "—"}
                          </WfBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </WfPanel>

          <WfPanel
            title={`Immutable Audit Event Log (${events.length})`}
            subtitle="Append-only wf_events records. Update, delete, and truncate are blocked at the database level."
            actions={
              <select
                className="wf-select wf-no-print"
                style={{ width: "170px" }}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter audit category"
              >
                <option value="">All categories</option>
                <option value="definition">definition</option>
                <option value="version">version</option>
                <option value="run">run</option>
                <option value="approval">approval</option>
                <option value="delegation">delegation</option>
                <option value="task">task</option>
                <option value="sla">sla</option>
                <option value="dead_letter">dead_letter</option>
                <option value="policy">policy</option>
                <option value="security">security</option>
              </select>
            }
          >
            {events.length === 0 ? (
              <WfEmptyState title="No audit events" description="No workflow audit events matched this filter window." />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th className="wf-tabular">Timestamp (IST)</th>
                      <th>Category</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>References</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="wf-tabular" style={{ whiteSpace: "nowrap", fontSize: "0.78rem" }}>
                          {formatIstDateTime(ev.at ?? ev.occurred_at)}
                        </td>
                        <td>
                          <WfBadge tone={ev.category === "security" ? "danger" : statusTone(ev.category)}>
                            {ev.category}
                          </WfBadge>
                        </td>
                        <td className="wf-mono" style={{ fontWeight: 600 }}>
                          {ev.action}
                        </td>
                        <td style={{ fontSize: "0.78rem" }}>
                          <span className="wf-mono">{shortId(ev.actor_user_id)}</span>
                          {ev.actor_role ? ` (${ev.actor_role})` : ""}
                        </td>
                        <td className="wf-mono" style={{ fontSize: "0.74rem", color: "var(--wf-muted)" }}>
                          {ev.definition_id ? `def:${shortId(ev.definition_id)} ` : ""}
                          {ev.run_id ? `run:${shortId(ev.run_id)}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </WfPanel>
        </>
      ) : null}
    </div>
  );
}
