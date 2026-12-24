"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  PriorityBadge,
  SlaBadge,
  StatusPill,
} from "./_components/HelpdeskUI";
import {
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkDashboard,
  type HdkMyDuties,
  type HdkReportResponse,
  type HdkTicket,
} from "./_lib/api";

export default function HelpdeskDashboardPage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [dash, setDash] = useState<HdkDashboard | null>(null);
  const [openRep, setOpenRep] = useState<HdkReportResponse | null>(null);
  const [volRep, setVolRep] = useState<HdkReportResponse | null>(null);
  const [queueRep, setQueueRep] = useState<HdkReportResponse | null>(null);
  const [agentRep, setAgentRep] = useState<HdkReportResponse | null>(null);
  const [trendsRep, setTrendsRep] = useState<HdkReportResponse | null>(null);
  const [recentTickets, setRecentTickets] = useState<HdkTicket[]>([]);
  const [campusFilter, setCampusFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, dashRes, ticketsRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.dashboard(),
        hdkApi.tickets({ campus_id: campusFilter || undefined, limit: 20, offset: 0 }),
      ]);
      setMe(myRes);
      setDash(dashRes);
      setRecentTickets(ticketsRes.rows ?? []);

      const caps = deriveHdkCapabilities(myRes);
      if (caps.canViewReports) {
        const q = { campus_id: campusFilter || undefined };
        const [o, v, qw, aw, tr] = await Promise.all([
          hdkApi.report({ kind: "open", ...q }).catch(() => null),
          hdkApi.report({ kind: "volume", ...q }).catch(() => null),
          hdkApi.report({ kind: "queue_workload", ...q }).catch(() => null),
          hdkApi.report({ kind: "agent_workload", ...q }).catch(() => null),
          hdkApi.report({ kind: "trends", ...q }).catch(() => null),
        ]);
        setOpenRep(o);
        setVolRep(v);
        setQueueRep(qw);
        setAgentRep(aw);
        setTrendsRep(tr);
      } else {
        setOpenRep(null);
        setVolRep(null);
        setQueueRep(null);
        setAgentRep(null);
        setTrendsRep(null);
      }
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load Helpdesk dashboard.");
    } finally {
      setLoading(false);
    }
  }, [campusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);
  const openRows = openRep?.rows ?? [];
  const volRows = volRep?.rows ?? [];

  const totalVolume = volRows.reduce((acc, r) => acc + Number(r.tickets ?? 0), 0);
  const sumOpenByStatus = (statuses: string[]) =>
    openRows
      .filter((r) => statuses.includes(String(r.status ?? "")))
      .reduce((acc, r) => acc + Number(r.tickets ?? 0), 0);

  const openInProgress = sumOpenByStatus(["acknowledged", "triaged", "assigned", "in_progress", "reopened"]);
  const awaitingCount = sumOpenByStatus(["awaiting_requester", "awaiting_third_party"]);
  const newUnassignedCount = (dash?.work?.unrouted ?? 0) + (dash?.work?.unassigned ?? 0);

  const filteredRecent = departmentFilter.trim()
    ? recentTickets.filter((t) => (t.department ?? "").toLowerCase().includes(departmentFilter.trim().toLowerCase()))
    : recentTickets;

  return (
    <div className="hdk-stack">
      <PageHero
        title="Campus Helpdesk & Service Desk"
        subtitle="Real-time operational overview powered strictly by M38 backend dashboard and aggregate reporting APIs. All counts are scoped to your assigned helpdesk duties and campus."
        actions={
          <>
            <Link href="/admin/helpdesk/queue" className="hdk-btn hdk-btn-primary">
              Open Ticket Queue
            </Link>
            <Link href="/portal/helpdesk" className="hdk-btn hdk-btn-gold">
              Requester Portal
            </Link>
            <button type="button" className="hdk-btn hdk-btn-secondary" onClick={() => void load()} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      {!loading && me && !caps.hasAnyDuty ? (
        <Banner
          kind="warn"
          message="No active M38 helpdesk duties are assigned to your account. Principals, administrators, and teachers do not receive implicit helpdesk powers. Use the Requester Portal to submit or track your own support requests."
        />
      ) : null}

      <GlassCard title="Scope Filters & Active Duties">
        <div className="hdk-form-grid">
          <label className="hdk-field">
            Campus ID (UUID filter)
            <input
              className="hdk-input hdk-mono"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              placeholder="All authorised campuses"
            />
          </label>
          <label className="hdk-field">
            Department filter (recent list)
            <input
              className="hdk-input"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              placeholder="e.g. IT, Facilities, Transport"
            />
          </label>
          <div className="hdk-field">
            Assigned Duties
            <div className="hdk-actions" style={{ marginTop: 4 }}>
              {caps.roles.length > 0 ? (
                caps.roles.map((r) => <StatusPill key={r} status={r} />)
              ) : (
                <span className="hdk-muted">Requester only ({formatLabel(me?.requester_kind)})</span>
              )}
            </div>
          </div>
        </div>
      </GlassCard>

      <div className="hdk-kpi-grid">
        <KpiCard
          label="Total Volume (90d)"
          value={caps.canViewReports ? totalVolume : "—"}
          note={caps.canViewReports ? "From /reports?kind=volume" : "Requires report duty"}
        />
        <KpiCard
          label="New & Unassigned"
          value={dash?.work ? newUnassignedCount : "—"}
          note={dash?.work ? `${dash.work.unrouted} unrouted · ${dash.work.unassigned} unassigned` : "Staff duty required"}
          accent={newUnassignedCount > 0 ? "gold" : "default"}
        />
        <KpiCard
          label="Open & In Progress"
          value={caps.canViewReports ? openInProgress : dash?.work?.assigned_to_me ?? "—"}
          note={dash?.work ? `${dash.work.assigned_to_me} assigned to you` : "Active workload"}
        />
        <KpiCard
          label="Awaiting Requester / 3rd Party"
          value={caps.canViewReports ? awaitingCount : dash?.mine.awaiting_my_reply ?? 0}
          note="Paused / waiting queues"
        />
        <KpiCard
          label="Resolved (My 30d)"
          value={dash?.mine.resolved_last_30_days ?? 0}
          note={`${dash?.mine.open ?? 0} of your own requests open`}
          accent="success"
        />
        <KpiCard
          label="SLA At-Risk"
          value={dash?.work?.at_risk ?? "—"}
          note="Backend business-minute clock"
          accent={(dash?.work?.at_risk ?? 0) > 0 ? "gold" : "default"}
        />
        <KpiCard
          label="SLA Breached"
          value={dash?.work?.breached ?? "—"}
          note="Requires immediate triage"
          accent={(dash?.work?.breached ?? 0) > 0 ? "danger" : "default"}
        />
        <KpiCard
          label="Escalated / Approvals"
          value={dash?.work ? `${dash.work.escalated} / ${dash.work.pending_approvals}` : "—"}
          note="Escalations · Pending approvals"
          accent={(dash?.work?.escalated ?? 0) > 0 ? "danger" : "default"}
        />
      </div>

      <div className="hdk-split">
        <GlassCard
          title="Queue Workload"
          actions={
            <Link href="/admin/helpdesk/teams" className="hdk-btn hdk-btn-secondary hdk-btn-sm">
              Manage Queues
            </Link>
          }
        >
          {queueRep && queueRep.rows.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Queue</th>
                    <th>Campus</th>
                    <th>Open</th>
                    <th>Unassigned</th>
                    <th>Breached</th>
                  </tr>
                </thead>
                <tbody>
                  {queueRep.rows.slice(0, 10).map((row, i) => (
                    <tr key={i}>
                      <td className="hdk-mono">{String(row.queue_name ?? formatShortId(String(row.queue_id ?? "")))}</td>
                      <td className="hdk-mono">{formatShortId(String(row.campus_id ?? ""))}</td>
                      <td className="hdk-tabular">{String(row.open ?? row.tickets ?? 0)}</td>
                      <td className="hdk-tabular">{String(row.unassigned ?? 0)}</td>
                      <td className="hdk-tabular">{String(row.breached ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={caps.canViewReports ? "No queue workload rows in current scope." : "Queue workload requires a reporting duty."} />
          )}
        </GlassCard>

        <GlassCard
          title="Agent Workload"
          actions={
            <Link href="/admin/helpdesk/reports" className="hdk-btn hdk-btn-secondary hdk-btn-sm">
              Full Reports
            </Link>
          }
        >
          {agentRep && agentRep.rows.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Open Assigned</th>
                    <th>Resolved</th>
                    <th>Breached</th>
                  </tr>
                </thead>
                <tbody>
                  {agentRep.rows.slice(0, 10).map((row, i) => (
                    <tr key={i}>
                      <td className="hdk-mono">{formatShortId(String(row.assigned_to ?? row.user_id ?? ""))}</td>
                      <td className="hdk-tabular">{String(row.open ?? row.tickets ?? 0)}</td>
                      <td className="hdk-tabular">{String(row.resolved ?? 0)}</td>
                      <td className="hdk-tabular">{String(row.breached ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={caps.canViewReports ? "No agent workload rows in current scope." : "Agent workload requires a reporting duty."} />
          )}
        </GlassCard>
      </div>

      <GlassCard title="Resolution & Volume Trends">
        {trendsRep && trendsRep.rows.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  {Object.keys(trendsRep.rows[0] ?? {}).map((col) => (
                    <th key={col}>{formatLabel(col)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trendsRep.rows.slice(0, 12).map((row, i) => (
                  <tr key={i}>
                    {Object.entries(row).map(([k, v]) => (
                      <td key={k} className="hdk-tabular">
                        {v === null || v === undefined ? "—" : String(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message={caps.canViewReports ? "No trend rows returned for the selected range." : "Trends require a reporting duty."} />
        )}
      </GlassCard>

      <GlassCard
        title="Recent Ticket Activity"
        actions={
          <Link href="/admin/helpdesk/queue" className="hdk-btn hdk-btn-secondary hdk-btn-sm">
            View All Tickets
          </Link>
        }
      >
        {filteredRecent.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>SLA</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecent.map((t) => (
                  <tr key={t.id}>
                    <td className="hdk-mono hdk-tabular">
                      <Link href={`/admin/helpdesk/tickets/${t.id}`}>{t.ticket_no}</Link>
                    </td>
                    <td>{t.subject}</td>
                    <td>
                      <StatusPill status={t.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td>
                      <SlaBadge state={t.sla?.resolution ?? t.sla?.first_response ?? null} />
                    </td>
                    <td className="hdk-tabular">{formatDateTime(t.updated_at ?? t.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="No tickets visible in your current scope." />
        )}
      </GlassCard>
    </div>
  );
}
