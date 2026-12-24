"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Banner, EmptyState, GlassCard, KpiCard, PageHero, StatusPill } from "../_components/HelpdeskUI";
import {
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatShortId,
  hdkApi,
  type HdkApproval,
  type HdkMyDuties,
} from "../_lib/api";

export default function ApprovalsGovernancePage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [approvals, setApprovals] = useState<HdkApproval[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, aRes] = await Promise.all([hdkApi.myDuties(), hdkApi.approvals().catch(() => [])]);
      setMe(myRes);
      setApprovals(aRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load approvals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);
  const pending = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status !== "pending");

  async function decide(id: string, decision: "approved" | "rejected") {
    const reason = (reasons[id] ?? "").trim();
    if (reason.length < 3) {
      setError("A mandatory decision reason (at least 3 characters) is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.decideApproval(id, { decision, reason });
      setNotice(`Approval ${decision}. Decision is final and recorded in the immutable governance trail.`);
      await load();
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Approval decision could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Approvals & Maker-Checker Governance"
        subtitle="Review pending service-desk approvals. Strict separation of duties is enforced by the database: the decider cannot be the requester, ticket creator, or the person who requested approval. Decisions are final; a rejection automatically cancels the ticket."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="hdk-kpi-grid">
        <KpiCard label="Pending Approvals" value={pending.length} accent={pending.length > 0 ? "gold" : "default"} />
        <KpiCard label="Approved" value={decided.filter((d) => d.status === "approved").length} accent="success" />
        <KpiCard label="Rejected" value={decided.filter((d) => d.status === "rejected").length} accent="danger" />
      </div>

      <GlassCard title={`Pending Approval Requests (${pending.length})`}>
        {pending.length > 0 ? (
          <div className="hdk-stack">
            {pending.map((a) => (
              <div key={a.id} className="hdk-subpanel">
                <div className="hdk-actions" style={{ justifyContent: "space-between" }}>
                  <div>
                    <Link href={`/admin/helpdesk/tickets/${a.ticket_id}`} className="hdk-mono" style={{ fontWeight: 700 }}>
                      {a.ticket_no ?? formatShortId(a.ticket_id)}
                    </Link>
                    {a.subject ? <span style={{ marginLeft: 10, fontWeight: 600 }}>{a.subject}</span> : null}
                  </div>
                  <StatusPill status={a.status} />
                </div>
                <div className="hdk-muted">
                  Requested by {formatShortId(a.requested_by)} · {formatDateTime(a.created_at)}
                </div>
                {a.reason ? <p style={{ margin: 0, fontSize: 13.5 }}>{a.reason}</p> : null}

                {caps.canApprove ? (
                  <div className="hdk-actions">
                    <input
                      className="hdk-input"
                      style={{ flex: 1, minWidth: 220 }}
                      placeholder="Mandatory decision reason…"
                      value={reasons[a.id] ?? ""}
                      onChange={(e) => setReasons((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    />
                    <button type="button" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy} onClick={() => void decide(a.id, "approved")}>
                      Approve
                    </button>
                    <button type="button" className="hdk-btn hdk-btn-danger hdk-btn-sm" disabled={busy} onClick={() => void decide(a.id, "rejected")}>
                      Reject (Cancels Ticket)
                    </button>
                  </div>
                ) : (
                  <span className="hdk-muted">Approval decisions require helpdesk_admin, service_manager, or campus_manager duty.</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message={loading ? "Loading approvals…" : "No pending approval requests."} />
        )}
      </GlassCard>

      <GlassCard title={`Decision History (${decided.length})`}>
        {decided.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Decision</th>
                  <th>Reason</th>
                  <th>Decided By</th>
                  <th>Decided At</th>
                </tr>
              </thead>
              <tbody>
                {decided.map((a) => (
                  <tr key={a.id}>
                    <td className="hdk-mono">
                      <Link href={`/admin/helpdesk/tickets/${a.ticket_id}`}>{a.ticket_no ?? formatShortId(a.ticket_id)}</Link>
                    </td>
                    <td>
                      <StatusPill status={a.status} />
                    </td>
                    <td>{a.decision_reason ?? a.reason ?? "—"}</td>
                    <td className="hdk-mono">{formatShortId(a.decided_by)}</td>
                    <td className="hdk-tabular">{formatDateTime(a.decided_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="No historical approval decisions in scope." />
        )}
      </GlassCard>
    </div>
  );
}
