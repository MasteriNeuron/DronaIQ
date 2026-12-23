"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, FileText, Printer, RefreshCw, ShieldCheck } from "lucide-react";
import {
  downloadCsv,
  eventsApi,
  type EventAnalyticsResponse,
  type EventAuditEntry,
  type EventReportResponse,
  type SchoolEvent,
} from "../_lib/api";
import {
  EvBadge,
  EvEmptyState,
  EvErrorNotice,
  EvKpiCard,
  categoryTone,
  formatEvDate,
  formatEvDateTime,
  statusTone,
} from "../_components/EventsUI";

type ReportsTab = "analytics" | "event_report" | "audit";

export default function ReportsConsole() {
  const [tab, setTab] = useState<ReportsTab>("analytics");
  const [analytics, setAnalytics] = useState<EventAnalyticsResponse | null>(null);
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [eventReport, setEventReport] = useState<EventReportResponse | null>(null);
  const [auditItems, setAuditItems] = useState<EventAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Filters
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [auditAction, setAuditAction] = useState("");

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await eventsApi.events.analytics({
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setAnalytics(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await eventsApi.events.audit({
        action: auditAction.trim() || undefined,
        limit: 100,
      });
      setAuditItems(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [auditAction]);

  const loadEventReport = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const rep = await eventsApi.events.report(id);
      setEventReport(rep);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [anRes, evRes, audRes] = await Promise.all([
          eventsApi.events.analytics().catch(() => null),
          eventsApi.events.list().catch(() => ({ items: [] as SchoolEvent[] })),
          eventsApi.events.audit({ limit: 100 }).catch(() => ({ items: [] as EventAuditEntry[] })),
        ]);
        if (!active) return;
        setAnalytics(anRes);
        const list = evRes.items ?? [];
        setEvents(list);
        setAuditItems(audRes.items ?? []);
        const first = list[0];
        if (first) setSelectedEventId(first.id);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const exportTrendsCsv = () => {
    if (!analytics) return;
    downloadCsv(
      "events-monthly-analytics.csv",
      ["Month", "Events", "Registrations", "Checked In"],
      analytics.trends.map((t) => [t.month, t.events, t.registrations, t.checked_in]),
    );
  };

  const exportAuditCsv = () => {
    downloadCsv(
      "events-audit-trail.csv",
      ["Timestamp", "Event", "Action", "Actor Role", "Actor ID"],
      auditItems.map((a) => [a.created_at, a.title ?? a.event_id, a.action, a.actor_role ?? "", a.actor_id ?? ""]),
    );
  };

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <BarChart3 size={13} aria-hidden />
              Analytics, Event Reports &amp; Audit
            </span>
            <h1 className="ev-hero-title ev-display">Reports &amp; Governance Audit</h1>
            <p className="ev-hero-subtitle">
              Track campus-scoped participation rates, capacity utilisation, monthly event trends, printable per-event
              reports, and the immutable M24 activity audit log.
            </p>
          </div>
          <div className="ev-hero-actions">
            <button type="button" className="ev-btn ev-btn-ghost" onClick={() => window.print()}>
              <Printer size={15} aria-hidden />
              Print View
            </button>
          </div>
        </div>
      </section>

      <div className="ev-tabs ev-no-print" role="tablist" aria-label="Reports tabs">
        <button type="button" className="ev-tab" data-active={tab === "analytics"} onClick={() => setTab("analytics")}>
          <BarChart3 size={15} aria-hidden />
          School / Campus Analytics
        </button>
        <button
          type="button"
          className="ev-tab"
          data-active={tab === "event_report"}
          onClick={() => {
            setTab("event_report");
            if (selectedEventId) void loadEventReport(selectedEventId);
          }}
        >
          <FileText size={15} aria-hidden />
          Per-Event Report
        </button>
        <button type="button" className="ev-tab" data-active={tab === "audit"} onClick={() => setTab("audit")}>
          <ShieldCheck size={15} aria-hidden />
          Audit Trail ({auditItems.length})
        </button>
      </div>

      <EvErrorNotice
        error={error}
        onRetry={() => {
          if (tab === "analytics") void loadAnalytics();
          else if (tab === "audit") void loadAudit();
          else if (selectedEventId) void loadEventReport(selectedEventId);
        }}
      />

      {tab === "analytics" ? (
        <>
          <div className="ev-card ev-no-print" style={{ padding: "0.9rem 1.2rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.55rem" }}>
              <input type="date" className="ev-input" style={{ width: "auto" }} aria-label="From date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <input type="date" className="ev-input" style={{ width: "auto" }} aria-label="To date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadAnalytics()}>
                <RefreshCw size={14} aria-hidden />
                Apply Range
              </button>
              <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={!analytics} onClick={exportTrendsCsv}>
                <Download size={14} aria-hidden />
                Export Trends CSV
              </button>
            </div>
          </div>

          {loading ? (
            <div className="ev-skeleton" style={{ height: 180 }} />
          ) : analytics ? (
            <>
              <div className="ev-kpi-grid">
                <EvKpiCard label="Approved Events" value={analytics.total_events} tone="navy" />
                <EvKpiCard label="Total Registrations" value={analytics.total_participants} tone="blue" />
                <EvKpiCard label="Checked In" value={analytics.checked_in} hint={`${Math.round(analytics.attendance_rate * 100)}% attendance rate`} tone="teal" />
                <EvKpiCard
                  label="Capacity Utilisation"
                  value={analytics.capacity_utilization !== null ? `${Math.round(analytics.capacity_utilization * 100)}%` : "—"}
                  tone="gold"
                />
              </div>

              <div className="ev-grid-2">
                <section className="ev-card">
                  <div className="ev-card-header">
                    <div>
                      <h2 className="ev-card-title ev-display">Monthly Participation Trends</h2>
                    </div>
                  </div>
                  {analytics.trends.length === 0 ? (
                    <EvEmptyState title="No trend data yet" description="Approved events in the selected date window will appear here." />
                  ) : (
                    <div className="ev-table-wrap">
                      <table className="ev-table">
                        <thead>
                          <tr>
                            <th>Month</th>
                            <th>Events</th>
                            <th>Registrations</th>
                            <th>Checked In</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analytics.trends.map((t) => (
                            <tr key={t.month}>
                              <td className="ev-tabular" style={{ fontWeight: 700, color: "var(--ev-navy)" }}>
                                {t.month}
                              </td>
                              <td className="ev-tabular">{t.events}</td>
                              <td className="ev-tabular">{t.registrations}</td>
                              <td className="ev-tabular">{t.checked_in}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="ev-card">
                  <div className="ev-card-header">
                    <div>
                      <h2 className="ev-card-title ev-display">Breakdown by Category &amp; Calendar</h2>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                    {Object.entries(analytics.by_calendar).map(([k, v]) => (
                      <EvBadge key={`cal-${k}`} tone="navy">
                        {k}: {v}
                      </EvBadge>
                    ))}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                    {Object.entries(analytics.by_category).map(([k, v]) => (
                      <EvBadge key={`cat-${k}`} tone={categoryTone(k)}>
                        {k.replace(/_/g, " ")}: {v}
                      </EvBadge>
                    ))}
                  </div>
                </section>
              </div>
            </>
          ) : (
            <EvEmptyState title="Analytics unavailable" description="Requires super_admin, principal, admin_staff, or accountant access." />
          )}
        </>
      ) : null}

      {tab === "event_report" ? (
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Per-Event Participation Report</h2>
              <p className="ev-card-desc">Select an event to inspect its verified summary and participant roster.</p>
            </div>
            <div className="ev-no-print" style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <select
                className="ev-select"
                style={{ width: "auto", maxWidth: "320px" }}
                value={selectedEventId}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  if (e.target.value) void loadEventReport(e.target.value);
                }}
              >
                <option value="">Select event…</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({formatEvDate(ev.starts_on)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {eventReport ? (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
                <EvBadge tone="navy">Total: {eventReport.summary?.total_participants ?? eventReport.participants.length}</EvBadge>
                <EvBadge tone="blue">Registered: {eventReport.summary?.registered ?? 0}</EvBadge>
                <EvBadge tone="teal">Checked In: {eventReport.summary?.checked_in ?? 0}</EvBadge>
                <EvBadge tone="amber">Waitlisted: {eventReport.summary?.waitlisted ?? 0}</EvBadge>
                <EvBadge tone="coral">Cancelled: {eventReport.summary?.cancelled ?? 0}</EvBadge>
              </div>

              {eventReport.participants.length === 0 ? (
                <EvEmptyState title="No participants in report" description="No registrations were recorded for this event." />
              ) : (
                <div className="ev-table-wrap">
                  <table className="ev-table">
                    <thead>
                      <tr>
                        <th>Participant</th>
                        <th>Status</th>
                        <th>Role / Category</th>
                        <th>Award</th>
                        <th>Checked In</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eventReport.participants.map((p) => (
                        <tr key={p.id}>
                          <td className="ev-tabular">{p.student_id ?? p.staff_id ?? p.id}</td>
                          <td>
                            <EvBadge tone={statusTone(p.status)}>{p.status.replace(/_/g, " ")}</EvBadge>
                          </td>
                          <td>{p.role_or_category || "—"}</td>
                          <td>{p.position_awarded || "participant"}</td>
                          <td className="ev-tabular">{formatEvDateTime(p.checked_in_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <EvEmptyState title="Select an event" description="Choose an event above to load its printable participation report." />
          )}
        </section>
      ) : null}

      {tab === "audit" ? (
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Event-Wide Audit Trail</h2>
              <p className="ev-card-desc">Campus-scoped chronological log of event creations, approvals, edits, and roster actions.</p>
            </div>
            <div className="ev-no-print" style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <input
                className="ev-input"
                style={{ width: "180px" }}
                placeholder="Filter by action…"
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
              />
              <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadAudit()}>
                Filter
              </button>
              <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" onClick={exportAuditCsv}>
                <Download size={14} aria-hidden />
                Export CSV
              </button>
            </div>
          </div>
          {auditItems.length === 0 ? (
            <EvEmptyState title="No audit entries found" description="Try clearing the action filter or check your campus scope." />
          ) : (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Event</th>
                    <th>Action</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {auditItems.map((a) => (
                    <tr key={a.id}>
                      <td className="ev-tabular" style={{ whiteSpace: "nowrap" }}>
                        {formatEvDateTime(a.created_at)}
                      </td>
                      <td style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{a.title || a.event_id}</td>
                      <td>{a.action}</td>
                      <td>
                        <EvBadge tone="neutral">{a.actor_role || "system"}</EvBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}
