"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  type AuditEventRecord,
  buildCsv,
  describeHostelError,
  downloadCsv,
  formatDateTime,
  hostelApi,
  type HostelRecord,
  type ReportKind,
  type ReportResponse,
  todayIsoDate,
} from "../_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  LoadingBlock,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

const REPORT_TABS: ReadonlyArray<{ kind: ReportKind; label: string }> = [
  { kind: "occupancy", label: "Occupancy" },
  { kind: "allocations", label: "Allocations" },
  { kind: "leaves", label: "Leaves" },
  { kind: "attendance", label: "Attendance" },
  { kind: "incidents", label: "Incidents" },
  { kind: "visitors", label: "Visitors" },
];

function thirtyDaysAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return d.toISOString().slice(0, 10);
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "—";
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(" · ");
  }
  return String(value);
}

export function ReportsAuditConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [hostelId, setHostelId] = useState("");
  const [view, setView] = useState<"reports" | "audit">("reports");

  const [reportKind, setReportKind] = useState<ReportKind>("occupancy");
  const [fromDate, setFromDate] = useState(thirtyDaysAgo);
  const [toDate, setToDate] = useState(todayIsoDate);
  const [report, setReport] = useState<ReportResponse | null>(null);

  const [actionFilter, setActionFilter] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHostels = useCallback(async () => {
    try {
      const list = await hostelApi.listHostels();
      setHostels(list);
    } catch (err) {
      setError(describeHostelError(err));
    }
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.report(reportKind, {
        hostel_id: hostelId || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setReport(data);
    } catch (err) {
      setReport(null);
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [reportKind, hostelId, fromDate, toDate]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.audit({
        hostel_id: hostelId || undefined,
        action: actionFilter.trim() || undefined,
        limit: 200,
      });
      setAuditEvents(data);
    } catch (err) {
      setAuditEvents([]);
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, [hostelId, actionFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHostels();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHostels]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (view === "reports") {
        void loadReport();
      } else {
        void loadAudit();
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [view, loadReport, loadAudit]);

  const reportColumns = useMemo(() => {
    if (!report || report.rows.length === 0) return [];
    const keys = new Set<string>();
    for (const row of report.rows) {
      for (const k of Object.keys(row)) {
        if (k !== "hostel_id" && k !== "campus_id") keys.add(k);
      }
    }
    return Array.from(keys);
  }, [report]);

  const exportReportCsv = () => {
    if (!report || report.rows.length === 0) return;
    const csv = buildCsv(
      reportColumns,
      report.rows.map((row) => reportColumns.map((col) => formatCell(row[col]))),
    );
    downloadCsv(`hostel-report-${report.kind}-${report.from}-to-${report.to}.csv`, csv);
  };

  const exportAuditCsv = () => {
    if (auditEvents.length === 0) return;
    const csv = buildCsv(
      ["Occurred At", "Action", "Ref Type", "Ref ID", "Actor ID", "Hostel ID", "Meta"],
      auditEvents.map((ev) => [
        ev.occurred_at,
        ev.action,
        ev.ref_type ?? "",
        ev.ref_id ?? "",
        ev.actor_id ?? "",
        ev.hostel_id ?? "",
        ev.meta ? JSON.stringify(ev.meta) : "",
      ]),
    );
    downloadCsv(`hostel-audit-${todayIsoDate()}.csv`, csv);
  };

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Analytics · Compliance · Immutable Audit"
        title="Hostel Reports & Audit Trail"
        subtitle="Generate scoped boarding reports across occupancy, allocations, leaves, attendance, restricted incidents, and visitors, or review the immutable administrator audit log."
        actions={
          <>
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => window.print()}
            >
              Print View
            </button>
            {view === "reports" ? (
              <button
                type="button"
                className="hst-btn hst-btn-gold"
                onClick={exportReportCsv}
                disabled={!report || report.rows.length === 0}
              >
                Export Report CSV
              </button>
            ) : (
              <button
                type="button"
                className="hst-btn hst-btn-gold"
                onClick={exportAuditCsv}
                disabled={auditEvents.length === 0}
              >
                Export Audit CSV
              </button>
            )}
          </>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker
            hostels={hostels}
            value={hostelId}
            onChange={setHostelId}
            includeAll
            allLabel="All accessible hostels"
          />
          {view === "reports" ? (
            <>
              <input
                type="date"
                aria-label="Report start date"
                className="hst-input"
                style={{ width: "auto" }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
              <span className="hst-hint">to</span>
              <input
                type="date"
                aria-label="Report end date"
                className="hst-input"
                style={{ width: "auto" }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </>
          ) : (
            <input
              aria-label="Filter audit action prefix"
              className="hst-input hst-mono"
              style={{ width: 220 }}
              placeholder="Action prefix (e.g. leave.)"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            />
          )}
        </div>

        <div className="hst-tabs" role="tablist" aria-label="Reports or audit">
          <button
            type="button"
            role="tab"
            aria-selected={view === "reports"}
            className="hst-tab"
            onClick={() => setView("reports")}
          >
            Operational Reports
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "audit"}
            className="hst-tab"
            onClick={() => setView("audit")}
          >
            Immutable Audit Log
          </button>
        </div>
      </section>

      {view === "reports" ? (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title" style={{ textTransform: "capitalize" }}>
                {reportKind} Report
              </h2>
              <p className="hst-card-sub">
                {report
                  ? `Window: ${report.from} to ${report.to} · Max 366 days · Formula-safe CSV export.`
                  : "Select a report category below."}
              </p>
            </div>
            <div className="hst-tabs" role="tablist" aria-label="Report kind">
              {REPORT_TABS.map((t) => (
                <button
                  key={t.kind}
                  type="button"
                  role="tab"
                  aria-selected={reportKind === t.kind}
                  className="hst-tab"
                  onClick={() => setReportKind(t.kind)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <LoadingBlock label="Generating hostel report..." />
          ) : !report || report.rows.length === 0 ? (
            <EmptyState
              title="No rows returned for this report"
              detail="Adjust your date range or hostel filter, or confirm your role has access to this report category."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    {reportColumns.map((col) => (
                      <th key={col}>{col.replace(/_/g, " ")}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row, idx) => (
                    <tr key={String(row.hostel_id ?? idx)}>
                      {reportColumns.map((col) => (
                        <td key={col} className="hst-num">
                          {formatCell(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="hst-card">
          <div className="hst-card-head">
            <div>
              <h2 className="hst-card-title">Immutable Audit Log ({auditEvents.length})</h2>
              <p className="hst-card-sub">
                Administrator-only trail of every hostel mutation, restricted incident read, and refused self-decision.
              </p>
            </div>
          </div>
          {loading ? (
            <LoadingBlock label="Loading audit trail..." />
          ) : auditEvents.length === 0 ? (
            <EmptyState
              title="No audit events found"
              detail="Audit access requires hostel manage capability (super_admin or principal)."
            />
          ) : (
            <div className="hst-table-wrap">
              <table className="hst-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Record</th>
                    <th>Actor</th>
                    <th>Metadata</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="hst-num">{formatDateTime(ev.occurred_at)}</td>
                      <td>
                        <StatusBadge
                          value={ev.action.startsWith("security.") ? "blocked" : "active"}
                          label={ev.action}
                          tone={ev.action.startsWith("security.") ? "danger" : "info"}
                        />
                      </td>
                      <td className="hst-mono">
                        {ev.ref_type ?? "—"} {ev.ref_id ? ev.ref_id.slice(0, 8) + "…" : ""}
                      </td>
                      <td className="hst-mono">
                        {ev.actor_id ? ev.actor_id.slice(0, 8) + "…" : "system"}
                      </td>
                      <td className="hst-mono hst-hint">
                        {ev.meta ? JSON.stringify(ev.meta) : "{}"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
