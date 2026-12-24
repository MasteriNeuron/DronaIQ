"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner, EmptyState, GlassCard, PageHero, PriorityBadge, StatusPill } from "../_components/HelpdeskUI";
import {
  HDK_REF_TYPES,
  HdkApiError,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkRef,
  type HdkRefType,
} from "../_lib/api";

const INTEGRATION_MATRIX = [
  {
    module: "M23 — Facilities & Maintenance",
    owner: "M23 owns work orders & fac_requests.desk_ticket_id",
    status: "Partial (Lookup Built, Caller Pending)",
    pill: "not_set",
    detail:
      "M38 links fac_request and fac_location and reports desk_ticket_id back-ref as matches / not_set / other_ticket. M38 exposes hdk_ticket_lookup_v1, but M23 does not yet call it.",
  },
  {
    module: "M36 — IT Assets & Classroom Devices",
    owner: "M36 owns itm_assets & itm_tickets",
    status: "Integration Pending",
    pill: "pending",
    detail:
      "M38 can link itm_asset and itm_ticket read-only, but M36 currently has no desk_ticket_id column and does not call hdk_ticket_lookup_v1.",
  },
  {
    module: "M15 Transport / M17 Finance / M37 Compliance",
    owner: "Specialist modules retain full ownership",
    status: "Read-Only Pointers Built",
    pill: "active",
    detail: "M38 supports read-only references to transport_route, vendor, fixed_asset, cmp_obligation, and cmp_finding.",
  },
  {
    module: "M22 Medical & M34 Safeguarding",
    owner: "Strictly confidential specialist modules",
    status: "Refused by Design",
    pill: "refused",
    detail:
      "No link, no text, no attachment, and no event is permitted. Text screening refuses medical/safeguarding disclosures and directs users to M22/M34.",
  },
  {
    module: "M21 Reception & M35 Extended Day",
    owner: "Not in this backend lineage",
    status: "No Contract",
    pill: "retired",
    detail: "No confirmed integration contract exists in this lineage; non-allowlisted references are refused.",
  },
  {
    module: "M29 Workflow / M26 Reports / M30 Email",
    owner: "Platform boundaries",
    status: "Scoped / Not Connected",
    pill: "paused",
    detail:
      "M29 receives opaque {id} domain events only (no helpdesk workflow adapter). M26 is not integrated (M38 uses its own 14 aggregate reports). M30 has no inbound-email ingestion.",
  },
];

export default function CrossModuleIntegrationsPage() {
  const [ticketId, setTicketId] = useState("");
  const [ticketRefs, setTicketRefs] = useState<HdkRef[]>([]);
  const [ticketLookup, setTicketLookup] = useState<{
    id: string;
    ticket_no: string;
    campus_id: string;
    status: string;
    priority: string;
    closed: boolean;
  } | null>(null);

  const [revType, setRevType] = useState<HdkRefType>("fac_request");
  const [revId, setRevId] = useState("");
  const [revResults, setRevResults] = useState<Array<{ ticket_id: string; ticket_no: string; status: string; priority: string }>>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function inspectTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const [r, l] = await Promise.all([
        hdkApi.refs(ticketId.trim()),
        hdkApi.lookupTicket(ticketId.trim()).catch(() => null),
      ]);
      setTicketRefs(r);
      setTicketLookup(l);
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to load ticket references.");
    } finally {
      setBusy(false);
    }
  }

  async function reverseLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!revId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const rows = await hdkApi.refsLookup({ ref_type: revType, ref_id: revId.trim() });
      setRevResults(rows);
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to look up linked tickets.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Cross-Module Service References & Boundaries"
        subtitle="Inspect read-only pointers between helpdesk tickets and specialist records. Specialist operational workflows remain exclusively inside their owning modules — M38 never duplicates facilities work orders, IT repairs, medical records, or safeguarding cases."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      <GlassCard title="Honest Integration Contract Status">
        <div className="hdk-table-wrap">
          <table className="hdk-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Ownership Boundary</th>
                <th>Contract Status</th>
                <th>Details & Limitations</th>
              </tr>
            </thead>
            <tbody>
              {INTEGRATION_MATRIX.map((row) => (
                <tr key={row.module}>
                  <td>
                    <strong>{row.module}</strong>
                  </td>
                  <td>{row.owner}</td>
                  <td>
                    <StatusPill status={row.pill} />
                    <div className="hdk-muted">{row.status}</div>
                  </td>
                  <td style={{ fontSize: 12.5 }}>{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <div className="hdk-split">
        <GlassCard title="Inspect Ticket Specialist References">
          <form className="hdk-actions" onSubmit={inspectTicket} style={{ marginBottom: 12 }}>
            <input
              className="hdk-input hdk-mono"
              style={{ flex: 1 }}
              placeholder="Helpdesk Ticket UUID"
              value={ticketId}
              onChange={(e) => setTicketId(e.target.value)}
            />
            <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
              Inspect
            </button>
          </form>

          {ticketLookup ? (
            <div className="hdk-subpanel" style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: 12.5 }}>Minimal Text-Free Lookup Contract (hdk_ticket_lookup_v1)</strong>
              <div className="hdk-actions">
                <Link href={`/admin/helpdesk/tickets/${ticketLookup.id}`} className="hdk-mono">
                  {ticketLookup.ticket_no}
                </Link>
                <StatusPill status={ticketLookup.status} />
                <PriorityBadge priority={ticketLookup.priority} />
                <span className="hdk-muted">Closed: {ticketLookup.closed ? "Yes" : "No"}</span>
              </div>
            </div>
          ) : null}

          {ticketRefs.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Type</th>
                    <th>Record ID</th>
                    <th>External Status</th>
                    <th>Back-Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {ticketRefs.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.module}</strong>
                      </td>
                      <td>{formatLabel(r.ref_type)}</td>
                      <td className="hdk-mono">{formatShortId(r.ref_id)}</td>
                      <td>
                        <StatusPill status={r.external_status ?? "read_only"} />
                      </td>
                      <td>{r.back_ref_status ? <StatusPill status={r.back_ref_status} /> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="Enter a ticket UUID to inspect its linked M23/M36/M15/M17/M37 records." />
          )}
        </GlassCard>

        <GlassCard title="Reverse Lookup: Specialist Record → Helpdesk Tickets">
          <form className="hdk-form-grid" onSubmit={reverseLookup} style={{ marginBottom: 12 }}>
            <select className="hdk-select" value={revType} onChange={(e) => setRevType(e.target.value as HdkRefType)}>
              {HDK_REF_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {formatLabel(rt)}
                </option>
              ))}
            </select>
            <input className="hdk-input hdk-mono" placeholder="Specialist Record UUID" value={revId} onChange={(e) => setRevId(e.target.value)} />
            <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
              Find Linked Tickets
            </button>
          </form>

          {revResults.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Status</th>
                    <th>Priority</th>
                  </tr>
                </thead>
                <tbody>
                  {revResults.map((row) => (
                    <tr key={row.ticket_id}>
                      <td className="hdk-mono">
                        <Link href={`/admin/helpdesk/tickets/${row.ticket_id}`}>{row.ticket_no}</Link>
                      </td>
                      <td>
                        <StatusPill status={row.status} />
                      </td>
                      <td>
                        <PriorityBadge priority={row.priority} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="Returns ticket numbers and states only (never ticket text or requester details)." />
          )}
        </GlassCard>
      </div>
    </div>
  );
}
