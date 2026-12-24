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
} from "../_components/HelpdeskUI";
import {
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkEscalationRow,
  type HdkMyDuties,
  type HdkSlaOverviewRow,
} from "../_lib/api";

export default function EscalationsPage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [atRiskRows, setAtRiskRows] = useState<HdkSlaOverviewRow[]>([]);
  const [breachedRows, setBreachedRows] = useState<HdkSlaOverviewRow[]>([]);
  const [escalations, setEscalations] = useState<HdkEscalationRow[]>([]);
  const [ticketFilter, setTicketFilter] = useState("");

  // Manual escalation form
  const [escTicketId, setEscTicketId] = useState("");
  const [escVersion, setEscVersion] = useState(1);
  const [escReason, setEscReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, riskRes, breachRes, escRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.slaOverview({ state: "at_risk" }).catch(() => []),
        hdkApi.slaOverview({ state: "breached" }).catch(() => []),
        hdkApi.escalations({ ticket_id: ticketFilter.trim() || undefined }).catch(() => []),
      ]);
      setMe(myRes);
      setAtRiskRows(riskRes);
      setBreachedRows(breachRes);
      setEscalations(escRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load escalations.");
    } finally {
      setLoading(false);
    }
  }, [ticketFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);

  async function handleManualEscalate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.escalateTicket(escTicketId.trim(), {
        expected_version: escVersion,
        reason: escReason.trim(),
      });
      setEscReason("");
      setNotice("Manual escalation recorded. Generic in-app notices have been queued for responsible duty holders (queued does not confirm receipt).");
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to escalate ticket.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="SLA Escalations & Breach Watch"
        subtitle="Monitor at-risk and SLA-breached tickets, inspect append-only escalation stages (Level 1 At-Risk, Level 2 Breached, Level 3 Far Overdue, or Manual), and trigger manager escalations. Creating an escalation queues generic in-app notices only — it does not confirm delivery or receipt."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="hdk-kpi-grid">
        <KpiCard label="At-Risk Tickets" value={atRiskRows.length} accent={atRiskRows.length > 0 ? "gold" : "default"} />
        <KpiCard label="Breached Tickets" value={breachedRows.length} accent={breachedRows.length > 0 ? "danger" : "default"} />
        <KpiCard label="Escalation Events" value={escalations.length} note="Append-only history" />
      </div>

      <div className="hdk-split">
        <GlassCard title={`SLA-Breached Tickets (${breachedRows.length})`}>
          {breachedRows.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Subject</th>
                    <th>Priority</th>
                    <th>Stage</th>
                    <th>SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {breachedRows.map((r) => (
                    <tr key={r.id}>
                      <td className="hdk-mono hdk-tabular">
                        <Link href={`/admin/helpdesk/tickets/${r.id}`}>{r.ticket_no}</Link>
                      </td>
                      <td>{r.subject}</td>
                      <td>
                        <PriorityBadge priority={r.priority} />
                      </td>
                      <td className="hdk-tabular">L{r.escalation_level}</td>
                      <td>
                        <SlaBadge state={r.sla?.resolution ?? r.sla?.first_response} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading…" : "No SLA-breached tickets in your scope."} />
          )}
        </GlassCard>

        <GlassCard title={`At-Risk Tickets (${atRiskRows.length})`}>
          {atRiskRows.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Subject</th>
                    <th>Priority</th>
                    <th>Stage</th>
                    <th>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {atRiskRows.map((r) => (
                    <tr key={r.id}>
                      <td className="hdk-mono hdk-tabular">
                        <Link href={`/admin/helpdesk/tickets/${r.id}`}>{r.ticket_no}</Link>
                      </td>
                      <td>{r.subject}</td>
                      <td>
                        <PriorityBadge priority={r.priority} />
                      </td>
                      <td className="hdk-tabular">L{r.escalation_level}</td>
                      <td className="hdk-tabular">{formatDateTime(r.sla?.res_due ?? r.sla?.fr_due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading…" : "No at-risk tickets in your scope."} />
          )}
        </GlassCard>
      </div>

      {caps.canAssignAndEscalate ? (
        <GlassCard title="Manual Escalation (Managers, up to Level 3)">
          <form className="hdk-form-grid" onSubmit={handleManualEscalate}>
            <input className="hdk-input hdk-mono" required placeholder="Ticket UUID" value={escTicketId} onChange={(e) => setEscTicketId(e.target.value)} />
            <input
              className="hdk-input"
              type="number"
              min={1}
              required
              placeholder="Expected Version"
              value={escVersion}
              onChange={(e) => setEscVersion(Number(e.target.value))}
            />
            <input className="hdk-input" required minLength={3} placeholder="Escalation reason" value={escReason} onChange={(e) => setEscReason(e.target.value)} />
            <button type="submit" className="hdk-btn hdk-btn-gold" disabled={busy}>
              Escalate Ticket
            </button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title={`Escalation History (${escalations.length})`}
        actions={
          <input
            className="hdk-input hdk-mono"
            style={{ width: 260 }}
            placeholder="Filter by Ticket UUID"
            value={ticketFilter}
            onChange={(e) => setTicketFilter(e.target.value)}
          />
        }
      >
        {escalations.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Level</th>
                  <th>Cause</th>
                  <th>Reason</th>
                  <th>In-App Notices Queued</th>
                  <th>Actor</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {escalations.map((e, i) => (
                  <tr key={i}>
                    <td className="hdk-mono hdk-tabular">
                      <Link href={`/admin/helpdesk/tickets/${e.ticket_id}`}>{e.ticket_no}</Link>
                    </td>
                    <td>
                      <StatusPill status={`Level ${e.level}`} />
                    </td>
                    <td>{formatLabel(e.cause)}</td>
                    <td>{e.reason ?? "—"}</td>
                    <td className="hdk-tabular">{e.notified} queued (not delivery-confirmed)</td>
                    <td className="hdk-mono">{e.by ? formatShortId(e.by) : "System Sweep"}</td>
                    <td className="hdk-tabular">{formatDateTime(e.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="No escalation history recorded." />
        )}
      </GlassCard>
    </div>
  );
}
