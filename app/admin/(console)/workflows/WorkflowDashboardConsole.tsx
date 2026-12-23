"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  WorkflowApiError,
  type WorkflowDashboard,
  type WorkflowDefinition,
  type WorkflowEvent,
  type WorkflowTask,
  type DefinitionStatus,
  type WorkflowKind,
} from "./_lib/api";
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
} from "./_components/WorkflowUI";

export default function WorkflowDashboardConsole() {
  const [dashboard, setDashboard] = useState<WorkflowDashboard | null>(null);
  const [definitions, setDefinitions] = useState<WorkflowDefinition[]>([]);
  const [tasks, setTasks] = useState<WorkflowTask[]>([]);
  const [events, setEvents] = useState<WorkflowEvent[]>([]);
  const [eventsRestricted, setEventsRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<"" | DefinitionStatus>("");
  const [kindFilter, setKindFilter] = useState<"" | WorkflowKind>("");
  const [campusFilter, setCampusFilter] = useState("");
  const [search, setSearch] = useState("");

  // Manual run trigger modal
  const [runTarget, setRunTarget] = useState<WorkflowDefinition | null>(null);
  const [runPayloadText, setRunPayloadText] = useState("{}");
  const [runCampusId, setRunCampusId] = useState("");
  const [runBusy, setRunBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, defs] = await Promise.all([
        workflowApi.getDashboard(),
        workflowApi.listDefinitions({
          status: statusFilter || undefined,
          kind: kindFilter || undefined,
          q: search.trim() || undefined,
        }),
      ]);
      setDashboard(dash);
      setDefinitions(Array.isArray(defs) ? defs : []);

      // Tasks (try school/campus-wide first, fallback to mine)
      try {
        const allTasks = await workflowApi.listTasks({ scope: "all" });
        setTasks(Array.isArray(allTasks) ? allTasks : []);
      } catch {
        try {
          const myTasks = await workflowApi.listTasks({ scope: "mine" });
          setTasks(Array.isArray(myTasks) ? myTasks : []);
        } catch {
          setTasks([]);
        }
      }

      // Recent workflow activity (school-wide admins only per M29 backend)
      try {
        const evs = await workflowApi.listEvents({ limit: 15 });
        setEvents(Array.isArray(evs) ? evs : []);
        setEventsRestricted(false);
      } catch (evErr) {
        if (evErr instanceof WorkflowApiError && evErr.status === 403) {
          setEventsRestricted(true);
          setEvents([]);
        } else {
          setEvents([]);
        }
      }
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, kindFilter, search]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const campusOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const d of definitions) {
      for (const c of d.campus_ids ?? []) ids.add(c);
    }
    return Array.from(ids);
  }, [definitions]);

  const filteredDefinitions = useMemo(() => {
    if (!campusFilter) return definitions;
    if (campusFilter === "__school_wide__") return definitions.filter((d) => (d.campus_ids?.length ?? 0) === 0);
    return definitions.filter((d) => (d.campus_ids ?? []).includes(campusFilter));
  }, [definitions, campusFilter]);

  const counts = useMemo(() => {
    const total = definitions.length;
    const published = definitions.filter((d) => Boolean(d.current_version_id)).length;
    const active = definitions.filter((d) => d.status === "active").length;
    const paused = definitions.filter((d) => d.status === "suspended").length;
    const withFailures = definitions.filter((d) => (d.failed_30d ?? 0) > 0).length;
    const pendingChanges = definitions.filter((d) => d.open_version?.state === "submitted").length;
    const atRiskTasks = tasks.filter((t) => (t.status === "open" || t.status === "in_progress") && t.sla_state === "at_risk").length;
    const overdueTasks = tasks.filter((t) => Boolean(t.overdue)).length;
    return { total, published, active, paused, withFailures, pendingChanges, atRiskTasks, overdueTasks };
  }, [definitions, tasks]);

  async function handleStartManualRun() {
    if (!runTarget) return;
    setRunBusy(true);
    setError(null);
    setNotice(null);
    try {
      let parsed: Record<string, unknown> = {};
      if (runPayloadText.trim()) {
        const raw = JSON.parse(runPayloadText) as unknown;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          throw new Error("Payload must be a JSON object.");
        }
        parsed = raw as Record<string, unknown>;
      }
      const created = await workflowApi.startRun({
        definition_id: runTarget.id,
        payload: parsed,
        campus_id: runCampusId.trim() || null,
      });
      setNotice(`Manual run ${shortId(created.id)} started for "${runTarget.name}" (status: ${created.status}).`);
      setRunTarget(null);
      setRunPayloadText("{}");
      setRunCampusId("");
      await loadAll();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setRunBusy(false);
    }
  }

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Workflow Automation & Governance"
        title="Workflow Control Centre"
        description="Monitor published school automations, maker-checker approval queues, task SLAs, execution health, and dead-letter recovery under M27 role and M28 campus governance."
        actions={
          <>
            <Link href="/admin/workflows/builder" className="wf-btn wf-btn-gold">
              + New Workflow
            </Link>
            <Link href="/admin/workflows/governance" className="wf-btn wf-btn-ghost-dark">
              Governance ({counts.pendingChanges})
            </Link>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => void loadAll()} disabled={loading}>
              Refresh
            </button>
          </>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Unable to load workflow telemetry">
          {error}
        </WfAlert>
      ) : null}

      {notice ? (
        <WfAlert tone="ok" title="Action confirmed">
          {notice}
        </WfAlert>
      ) : null}

      {loading && !dashboard ? (
        <WfLoadingBlock />
      ) : (
        <>
          <div className="wf-kpi-grid">
            <WfKpiCard
              label="Total / Published"
              value={`${counts.total} / ${counts.published}`}
              sub={`${counts.active} active · ${counts.paused} paused · ${counts.withFailures} with 30d failures`}
              accent="navy"
            />
            <WfKpiCard
              label="Pending Approvals"
              value={dashboard?.pending_approvals ?? 0}
              sub={`${dashboard?.overdue_approvals ?? 0} overdue · ${counts.pendingChanges} change requests`}
              accent={(dashboard?.overdue_approvals ?? 0) > 0 ? "danger" : "gold"}
            />
            <WfKpiCard
              label="Open Tasks"
              value={dashboard?.open_tasks ?? 0}
              sub={`${counts.overdueTasks} overdue · ${counts.atRiskTasks} at risk · ${dashboard?.breached_tasks ?? 0} breached`}
              accent={(dashboard?.breached_tasks ?? 0) > 0 ? "danger" : counts.atRiskTasks > 0 ? "warn" : "ok"}
            />
            <WfKpiCard
              label="Runs (30d)"
              value={Object.values(dashboard?.runs_by_status ?? {}).reduce((a, b) => a + (b ?? 0), 0)}
              sub={`${dashboard?.runs_by_status.completed ?? 0} completed · ${dashboard?.runs_by_status.waiting ?? 0} waiting`}
              accent="ok"
            />
            <WfKpiCard
              label="Failed & Dead Letters"
              value={`${dashboard?.runs_by_status.failed ?? 0} / ${dashboard?.dead_letters ?? 0}`}
              sub="Failed (30d) / Exhausted dead-letter queue"
              accent={(dashboard?.dead_letters ?? 0) > 0 ? "danger" : "navy"}
            />
          </div>

          <WfPanel
            title="Operational Quick Actions"
            subtitle="Direct links to governance queues, visual builder, execution monitoring, and audit reports."
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
              <Link href="/admin/workflows/builder" className="wf-btn wf-btn-primary">
                Open Visual Builder
              </Link>
              <Link href="/admin/workflows/governance" className="wf-btn wf-btn-outline">
                Review Change Approvals ({counts.pendingChanges})
              </Link>
              <Link href="/admin/workflows/approvals" className="wf-btn wf-btn-outline">
                Approvals Inbox ({dashboard?.pending_approvals ?? 0})
              </Link>
              <Link href="/admin/workflows/tasks" className="wf-btn wf-btn-outline">
                Task Inbox ({dashboard?.open_tasks ?? 0})
              </Link>
              <Link href="/admin/workflows/executions" className="wf-btn wf-btn-outline">
                Execution Monitor
              </Link>
              <Link href="/admin/workflows/dead-letters" className="wf-btn wf-btn-outline">
                Dead-Letter Console ({dashboard?.dead_letters ?? 0})
              </Link>
              <Link href="/admin/workflows/reports" className="wf-btn wf-btn-outline">
                Governance Reports & Audit
              </Link>
            </div>
          </WfPanel>

          <WfPanel
            title="Workflow & Rule Definitions"
            subtitle="Campus-scoped and school-wide definitions visible under your M27 role and M28 campus scope."
            actions={
              <div className="wf-toolbar" style={{ marginBottom: 0 }}>
                <input
                  type="search"
                  className="wf-input"
                  style={{ width: "190px" }}
                  placeholder="Search key or name..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className="wf-select"
                  style={{ width: "135px" }}
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value as "" | WorkflowKind)}
                  aria-label="Filter by kind"
                >
                  <option value="">All kinds</option>
                  <option value="workflow">Workflow</option>
                  <option value="rule">Rule</option>
                </select>
                <select
                  className="wf-select"
                  style={{ width: "145px" }}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "" | DefinitionStatus)}
                  aria-label="Filter by status"
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Paused / Suspended</option>
                  <option value="archived">Archived</option>
                </select>
                <select
                  className="wf-select"
                  style={{ width: "170px" }}
                  value={campusFilter}
                  onChange={(e) => setCampusFilter(e.target.value)}
                  aria-label="Filter by campus scope"
                >
                  <option value="">All visible scopes</option>
                  <option value="__school_wide__">School-wide only</option>
                  {campusOptions.map((cid) => (
                    <option key={cid} value={cid}>
                      Campus {shortId(cid)}
                    </option>
                  ))}
                </select>
              </div>
            }
          >
            {filteredDefinitions.length === 0 ? (
              <WfEmptyState
                title="No workflows match these filters"
                description="Create a workflow from a verified template or adjust your status, kind, or campus filter."
                action={
                  <Link href="/admin/workflows/builder" className="wf-btn wf-btn-primary">
                    Build First Workflow
                  </Link>
                }
              />
            ) : (
              <div className="wf-table-wrap">
                <table className="wf-table">
                  <thead>
                    <tr>
                      <th>Workflow</th>
                      <th>Trigger</th>
                      <th>Scope</th>
                      <th>Version State</th>
                      <th>Status</th>
                      <th className="wf-tabular">30d Runs / Failed</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDefinitions.map((def) => (
                      <tr key={def.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--wf-navy)" }}>{def.name}</div>
                          <div className="wf-mono" style={{ color: "var(--wf-muted)" }}>
                            {def.key} · <WfBadge tone={statusTone(def.kind)}>{def.kind}</WfBadge>
                          </div>
                        </td>
                        <td>
                          <WfBadge tone="info">{def.trigger?.type ?? "unconfigured"}</WfBadge>
                          {def.trigger?.event_type ? (
                            <div className="wf-mono" style={{ marginTop: "0.2rem", color: "var(--wf-muted)" }}>
                              {def.trigger.event_type}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {(def.campus_ids?.length ?? 0) === 0 ? (
                            <WfBadge tone="neutral">School-wide</WfBadge>
                          ) : (
                            <WfBadge tone="gold">{def.campus_ids.length} campus(es)</WfBadge>
                          )}
                        </td>
                        <td>
                          {def.current_version ? (
                            <WfBadge tone="ok">Published v{def.current_version}</WfBadge>
                          ) : (
                            <WfBadge tone="neutral">Unpublished</WfBadge>
                          )}
                          {def.open_version ? (
                            <div style={{ marginTop: "0.25rem" }}>
                              <WfBadge tone={statusTone(def.open_version.state)}>
                                Open v{def.open_version.version} ({def.open_version.state})
                              </WfBadge>
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <WfBadge tone={statusTone(def.status)}>
                            {def.status === "suspended" ? "Paused" : def.status}
                          </WfBadge>
                        </td>
                        <td className="wf-tabular">
                          <strong>{def.runs_30d ?? 0}</strong> /{" "}
                          <span style={{ color: (def.failed_30d ?? 0) > 0 ? "var(--wf-danger)" : "var(--wf-muted)" }}>
                            {def.failed_30d ?? 0}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                            <Link
                              href={`/admin/workflows/builder?definitionId=${encodeURIComponent(def.id)}`}
                              className="wf-btn wf-btn-outline wf-btn-sm"
                            >
                              Edit
                            </Link>
                            <Link
                              href={`/admin/workflows/governance?definitionId=${encodeURIComponent(def.id)}`}
                              className="wf-btn wf-btn-outline wf-btn-sm"
                            >
                              Govern
                            </Link>
                            {def.status === "active" && def.current_version_id && def.trigger?.type === "manual" ? (
                              <button
                                type="button"
                                className="wf-btn wf-btn-primary wf-btn-sm"
                                onClick={() => setRunTarget(def)}
                              >
                                Run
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

          <div className="wf-grid-2">
            <WfPanel
              title="Recent Execution Failures & Dead Letters"
              subtitle="Latest failed or dead-lettered runs requiring administrator review."
              actions={
                <Link href="/admin/workflows/dead-letters" className="wf-btn wf-btn-outline wf-btn-sm">
                  Open Dead-Letter Console
                </Link>
              }
            >
              {(dashboard?.recent_failures?.length ?? 0) === 0 ? (
                <WfEmptyState
                  title="No recent failures"
                  description="All recent workflow runs in your scope completed or are waiting normally."
                />
              ) : (
                <div className="wf-timeline">
                  {dashboard?.recent_failures.map((r) => (
                    <div key={r.id} className="wf-timeline-item" data-status={r.status}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                        <strong>{r.definition}</strong>
                        <WfBadge tone={statusTone(r.status)}>{r.status}</WfBadge>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--wf-danger)", marginTop: "0.25rem" }}>
                        {r.error || "Execution error recorded"}
                      </div>
                      <div
                        className="wf-tabular"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          marginTop: "0.35rem",
                          fontSize: "0.74rem",
                          color: "var(--wf-muted)",
                        }}
                      >
                        <span>
                          Run {shortId(r.id)} · Requeues: {r.requeues}
                        </span>
                        <span>{formatIstDateTime(r.finished_at ?? r.started_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </WfPanel>

            <WfPanel
              title="Recent Workflow Governance Activity"
              subtitle="Append-only immutable M29 audit trail (never purged)."
              actions={
                <Link href="/admin/workflows/reports" className="wf-btn wf-btn-outline wf-btn-sm">
                  Full Audit Log
                </Link>
              }
            >
              {eventsRestricted ? (
                <WfAlert tone="info" title="School-wide audit scope required">
                  The school-wide workflow event log is restricted by the backend to school-wide administrators. Campus-scoped administrators can inspect run-specific events inside the Execution Monitor.
                </WfAlert>
              ) : events.length === 0 ? (
                <WfEmptyState title="No recent activity" description="Governance and execution events will appear here." />
              ) : (
                <div className="wf-timeline">
                  {events.map((ev) => (
                    <div key={ev.id} className="wf-timeline-item">
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                        <span className="wf-mono" style={{ fontWeight: 700, color: "var(--wf-navy)" }}>
                          {ev.action}
                        </span>
                        <WfBadge tone="neutral">{ev.category}</WfBadge>
                      </div>
                      <div
                        className="wf-tabular"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          marginTop: "0.3rem",
                          fontSize: "0.74rem",
                          color: "var(--wf-muted)",
                        }}
                      >
                        <span>
                          Actor: {shortId(ev.actor_user_id)} {ev.actor_role ? `(${ev.actor_role})` : ""}
                        </span>
                        <span>{formatIstDateTime(ev.at ?? ev.occurred_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </WfPanel>
          </div>
        </>
      )}

      <WfModal
        open={Boolean(runTarget)}
        title={runTarget ? `Start Manual Run · ${runTarget.name}` : "Start Manual Run"}
        onClose={() => setRunTarget(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setRunTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="wf-btn wf-btn-primary"
              onClick={() => void handleStartManualRun()}
              disabled={runBusy}
            >
              {runBusy ? "Starting..." : "Start Run"}
            </button>
          </>
        }
      >
        <div className="wf-form-grid">
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-manual-payload">
              Trigger Payload (JSON object)
            </label>
            <textarea
              id="wf-manual-payload"
              className="wf-textarea wf-mono"
              rows={5}
              value={runPayloadText}
              onChange={(e) => setRunPayloadText(e.target.value)}
            />
            <span className="wf-hint">
              Starter is recorded as the maker automatically; maker-checker prevents self-approval on subsequent approval steps.
            </span>
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-manual-campus">
              Campus UUID (optional for school-wide admins; required for campus-scoped users)
            </label>
            <input
              id="wf-manual-campus"
              className="wf-input wf-mono"
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              value={runCampusId}
              onChange={(e) => setRunCampusId(e.target.value)}
            />
          </div>
        </div>
      </WfModal>
    </div>
  );
}
