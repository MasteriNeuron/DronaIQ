"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  formatLabel,
  formatShortId,
  type CmpCalendarEntry,
} from "../../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../../_components/ComplianceUI";
import { istToday } from "@/lib/admin/format";

function isoOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return istToday(d.getTime());
}

export default function ComplianceCalendarPage() {
  const [fromDate, setFromDate] = useState(() => isoOffset(-30));
  const [toDate, setToDate] = useState(() => isoOffset(90));
  const [campusId, setCampusId] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [entries, setEntries] = useState<CmpCalendarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await cmpApi.calendar({
        from: fromDate,
        to: toDate,
        campus_id: campusId.trim() || undefined,
      });
      setEntries(list);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load compliance calendar.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, campusId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const kinds = Array.from(new Set(entries.map((e) => e.kind))).sort();
  const filtered = entries.filter((e) => {
    if (kindFilter && e.kind !== kindFilter) return false;
    if (onlyOverdue && !e.overdue) return false;
    return true;
  });

  const overdueCount = entries.filter((e) => e.overdue).length;

  return (
    <div className="cmp-stack">
      <PageHero
        title="Compliance Calendar & Deadlines"
        subtitle="Unified schedule of obligation due dates, evidence expiries, framework renewals, submission milestones, assessments, corrective actions, and risk reviews."
        actions={
          <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => void load()} disabled={loading}>
            {loading ? "Loading…" : "Reload Window"}
          </button>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      <Banner
        kind="info"
        message="Reminder notice: the daily compliance sweep queues generic in-app notices via M18. Queued reminders are never presented as externally delivered emails, SMS, or regulator filings."
      />

      <div className="cmp-kpi-grid">
        <KpiCard label="Events in Window" value={entries.length} note={`${fromDate} → ${toDate}`} />
        <KpiCard label="Overdue Items" value={overdueCount} accent={overdueCount > 0 ? "danger" : "success"} />
        <KpiCard label="Upcoming Items" value={entries.length - overdueCount} accent="gold" />
      </div>

      <GlassCard title="Calendar Filters (Max 400-Day Window)">
        <div className="cmp-form-grid">
          <label className="cmp-field">
            <span>From Date</span>
            <input className="cmp-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </label>
          <label className="cmp-field">
            <span>To Date</span>
            <input className="cmp-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </label>
          <label className="cmp-field">
            <span>Campus UUID (optional)</span>
            <input className="cmp-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} placeholder="Filter by campus" />
          </label>
          <label className="cmp-field">
            <span>Event Type</span>
            <select className="cmp-select" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
              <option value="">All Event Types</option>
              {kinds.map((k) => (
                <option key={k} value={k}>{formatLabel(k)}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="mt-2.5 inline-flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} />
          Show overdue items only
        </label>
      </GlassCard>

      <GlassCard title={`Scheduled Deadlines (${filtered.length})`}>
        {loading ? (
          <EmptyState message="Loading compliance calendar…" />
        ) : filtered.length === 0 ? (
          <EmptyState message="No compliance deadlines found in this window." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Item</th>
                  <th>Campus</th>
                  <th>Record Ref</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, idx) => (
                  <tr key={`${item.ref_id}-${item.kind}-${idx}`}>
                    <td className="cmp-tabular"><strong>{item.date}</strong></td>
                    <td>{formatLabel(item.kind)}</td>
                    <td>{item.title}</td>
                    <td className="cmp-mono">{item.campus_id ? formatShortId(item.campus_id) : "School-wide"}</td>
                    <td className="cmp-mono">{formatShortId(item.ref_id)}</td>
                    <td><StatusPill status={item.overdue ? "overdue" : "applicable"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
