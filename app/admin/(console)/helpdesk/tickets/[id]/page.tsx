"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Banner,
  EmptyState,
  GlassCard,
  PageHero,
  PriorityBadge,
  SlaBadge,
  StatusPill,
} from "../../_components/HelpdeskUI";
import {
  HDK_PRIORITIES,
  HDK_REF_MODULES,
  HDK_REF_TYPES,
  HDK_RESOLUTION_CODES,
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkAttachment,
  type HdkMyDuties,
  type HdkPriority,
  type HdkQueue,
  type HdkRef,
  type HdkRefModule,
  type HdkRefType,
  type HdkResolutionCode,
  type HdkTicketDetail,
} from "../../_lib/api";

export default function TicketDetailOperationsPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params?.id ?? "";

  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [detail, setDetail] = useState<HdkTicketDetail | null>(null);
  const [attachments, setAttachments] = useState<HdkAttachment[]>([]);
  const [refs, setRefs] = useState<HdkRef[]>([]);
  const [queues, setQueues] = useState<HdkQueue[]>([]);

  // Conversation tabs (strictly separated)
  const [convTab, setConvTab] = useState<"public" | "internal">("public");
  const [pubKind, setPubKind] = useState<"reply" | "clarification">("reply");
  const [pubBody, setPubBody] = useState("");
  const [intKind, setIntKind] = useState<"internal_note" | "handover">("internal_note");
  const [intBody, setIntBody] = useState("");

  // Lifecycle & triage controls
  const [triagePriority, setTriagePriority] = useState<HdkPriority>("normal");
  const [triageUrgency, setTriageUrgency] = useState<"low" | "medium" | "high">("medium");
  const [triageQueueId, setTriageQueueId] = useState("");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignReason, setAssignReason] = useState("");
  const [waitStatus, setWaitStatus] = useState<"in_progress" | "awaiting_requester" | "awaiting_third_party">("in_progress");
  const [waitNote, setWaitNote] = useState("");
  const [resCode, setResCode] = useState<HdkResolutionCode>("fixed");
  const [resSummary, setResSummary] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const [dupOfId, setDupOfId] = useState("");

  // Attachments & Cross-module Refs
  const [docId, setDocId] = useState("");
  const [docVis, setDocVis] = useState<"requester" | "internal">("internal");
  const [docClass, setDocClass] = useState<"attachment" | "evidence" | "resolution" | "restricted">("attachment");
  const [docNote, setDocNote] = useState("");
  const [openedDocId, setOpenedDocId] = useState<string | null>(null);

  const [refModule, setRefModule] = useState<HdkRefModule>("M23");
  const [refType, setRefType] = useState<HdkRefType>("fac_request");
  const [refId, setRefId] = useState("");
  const [refRelation, setRefRelation] = useState<"related" | "routed_to" | "originated_from" | "caused_by">("routed_to");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ticketId) return;
    setLoading(true);
    setError(null);
    try {
      const [myRes, dRes, aRes, rRes, qRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.ticket(ticketId),
        hdkApi.attachments(ticketId).catch(() => []),
        hdkApi.refs(ticketId).catch(() => []),
        hdkApi.queues().catch(() => []),
      ]);
      setMe(myRes);
      setDetail(dRes);
      setAttachments(aRes);
      setRefs(rRes);
      setQueues(qRes);
      if (dRes.ticket.priority) setTriagePriority(dRes.ticket.priority);
      if (dRes.ticket.urgency) setTriageUrgency(dRes.ticket.urgency);
      if (dRes.ticket.queue_id) setTriageQueueId(dRes.ticket.queue_id);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load ticket workspace.");
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);
  const ticket = detail?.ticket ?? null;
  const publicMessages = (detail?.messages ?? []).filter((m) => m.visibility === "requester");
  const internalMessages = (detail?.messages ?? []).filter((m) => m.visibility === "internal");

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      await load();
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        eyebrow={ticket ? `Ticket ${ticket.ticket_no} · v${ticket.version}` : "Ticket Workspace"}
        title={ticket ? ticket.subject : loading ? "Loading ticket…" : "Ticket Not Available"}
        subtitle={
          ticket
            ? `Campus ${formatShortId(ticket.campus_id)} · Source: ${formatLabel(ticket.source)} · Requester: ${formatLabel(ticket.requester_kind)} (${formatShortId(ticket.requester_user_id)})`
            : "Server-authoritative ticket workspace. Internal notes and staff-only attachments are never exposed to requesters."
        }
        actions={
          <>
            <Link href="/admin/helpdesk/queue" className="hdk-btn hdk-btn-secondary">
              ← Back to Queue
            </Link>
            <button type="button" className="hdk-btn hdk-btn-secondary" onClick={() => void load()} disabled={loading}>
              {loading ? "Reloading…" : "Reload"}
            </button>
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {ticket ? (
        <>
          <GlassCard title="Status, SLA & Lifecycle Snapshot">
            <div className="hdk-actions" style={{ justifyContent: "space-between", marginBottom: 12 }}>
              <div className="hdk-actions">
                <StatusPill status={ticket.status} />
                <PriorityBadge priority={ticket.priority} />
                <SlaBadge state={ticket.sla?.first_response ?? ticket.fr_result} label="First Response" />
                <SlaBadge state={ticket.sla?.resolution ?? ticket.res_result} label="Resolution" />
                {(ticket.escalation_level ?? 0) > 0 ? <StatusPill status={`Escalation L${ticket.escalation_level}`} /> : null}
              </div>
              <div className="hdk-muted hdk-tabular">
                FR Due: {formatDateTime(ticket.sla?.fr_due ?? ticket.fr_due)} · Res Due: {formatDateTime(ticket.sla?.res_due ?? ticket.res_due)}
              </div>
            </div>
            {ticket.description ? <p className="hdk-msg-body">{ticket.description}</p> : null}
            {ticket.form_data && Object.keys(ticket.form_data).length > 0 ? (
              <div className="hdk-subpanel" style={{ marginTop: 12 }}>
                <strong style={{ fontSize: 12.5 }}>Submitted Service Form Data</strong>
                <div className="hdk-form-grid">
                  {Object.entries(ticket.form_data).map(([k, v]) => (
                    <div key={k} style={{ fontSize: 13 }}>
                      <span className="hdk-muted">{formatLabel(k)}: </span>
                      <strong>{String(v)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {detail?.approval ? (
              <div style={{ marginTop: 12 }}>
                <Banner
                  kind={detail.approval.status === "pending" ? "warn" : detail.approval.status === "approved" ? "success" : "error"}
                  message={`Approval ${formatLabel(detail.approval.status)}: ${detail.approval.reason ?? "No reason noted."}`}
                />
              </div>
            ) : null}
            {ticket.duplicate_of ? (
              <div style={{ marginTop: 10 }} className="hdk-muted">
                Marked duplicate of{" "}
                <Link href={`/admin/helpdesk/tickets/${ticket.duplicate_of}`} className="hdk-mono">
                  {ticket.duplicate_of}
                </Link>
              </div>
            ) : null}
          </GlassCard>

          <div className="hdk-split-wide">
            <div className="hdk-stack">
              <GlassCard
                title="Conversation — Public Replies vs Private Internal Notes"
                actions={
                  <div className="hdk-tabs" style={{ borderBottom: "none", paddingBottom: 0 }}>
                    <button
                      type="button"
                      className={`hdk-tab${convTab === "public" ? " hdk-tab-active" : ""}`}
                      onClick={() => setConvTab("public")}
                    >
                      Requester-Visible ({publicMessages.length})
                    </button>
                    <button
                      type="button"
                      className={`hdk-tab${convTab === "internal" ? " hdk-tab-active" : ""}`}
                      onClick={() => setConvTab("internal")}
                    >
                      Internal Notes & Handover ({internalMessages.length})
                    </button>
                  </div>
                }
              >
                {convTab === "public" ? (
                  <div className="hdk-stack">
                    <Banner
                      kind="info"
                      message="Messages posted here are visible to the requester and queue an in-app notice (queued does not guarantee delivery). Selecting Clarification moves the ticket to Awaiting Requester."
                    />
                    {publicMessages.length > 0 ? (
                      <div className="hdk-msg-list">
                        {publicMessages.map((m) => (
                          <div key={m.id} className="hdk-msg-public">
                            <div className="hdk-msg-meta">
                              <strong>
                                {formatLabel(m.kind)} · {formatShortId(m.author)}
                              </strong>
                              <span className="hdk-tabular">{formatDateTime(m.at)}</span>
                            </div>
                            <p className="hdk-msg-body">{m.body}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState message="No requester-visible messages yet." />
                    )}

                    {caps.canWorkTickets ? (
                      <form
                        className="hdk-subpanel"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!pubBody.trim()) return;
                          void runAction(`Posted requester-visible ${pubKind}. We have notified the requester in-app.`, async () => {
                            await hdkApi.addMessage(ticket.id, { kind: pubKind, body: pubBody.trim() });
                            setPubBody("");
                          });
                        }}
                      >
                        <div className="hdk-actions">
                          <select className="hdk-select" style={{ maxWidth: 240 }} value={pubKind} onChange={(e) => setPubKind(e.target.value as "reply" | "clarification")}>
                            <option value="reply">Public Reply</option>
                            <option value="clarification">Clarification Request (Awaiting Requester)</option>
                          </select>
                        </div>
                        <textarea
                          className="hdk-textarea"
                          rows={3}
                          placeholder="Write a requester-visible reply…"
                          value={pubBody}
                          onChange={(e) => setPubBody(e.target.value)}
                        />
                        <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy || !pubBody.trim()}>
                          Send Requester-Visible Message
                        </button>
                      </form>
                    ) : null}
                  </div>
                ) : (
                  <div className="hdk-stack">
                    <Banner
                      kind="warn"
                      message="STAFF ONLY — Internal notes and handover entries are strictly hidden from requesters and excluded from general reports."
                    />
                    {internalMessages.length > 0 ? (
                      <div className="hdk-msg-list">
                        {internalMessages.map((m) => (
                          <div key={m.id} className="hdk-msg-internal">
                            <div className="hdk-msg-meta">
                              <strong>
                                [INTERNAL] {formatLabel(m.kind)} · {formatShortId(m.author)}
                              </strong>
                              <span className="hdk-tabular">{formatDateTime(m.at)}</span>
                            </div>
                            <p className="hdk-msg-body">{m.body}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState message="No internal notes or handover entries yet." />
                    )}

                    {caps.canWorkTickets ? (
                      <form
                        className="hdk-subpanel"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!intBody.trim()) return;
                          void runAction(`Saved private ${formatLabel(intKind)}.`, async () => {
                            await hdkApi.addMessage(ticket.id, { kind: intKind, body: intBody.trim() });
                            setIntBody("");
                          });
                        }}
                      >
                        <select className="hdk-select" style={{ maxWidth: 240 }} value={intKind} onChange={(e) => setIntKind(e.target.value as "internal_note" | "handover")}>
                          <option value="internal_note">Private Internal Note</option>
                          <option value="handover">Shift / Team Handover</option>
                        </select>
                        <textarea
                          className="hdk-textarea"
                          rows={3}
                          placeholder="Write a private staff-only note…"
                          value={intBody}
                          onChange={(e) => setIntBody(e.target.value)}
                        />
                        <button type="submit" className="hdk-btn hdk-btn-gold hdk-btn-sm" disabled={busy || !intBody.trim()}>
                          Save Private Note
                        </button>
                      </form>
                    ) : null}
                  </div>
                )}
              </GlassCard>

              <GlassCard title={`Attachments (${attachments.length}) — M25 Document References`}>
                {openedDocId ? (
                  <Banner
                    kind="info"
                    message={`M25 Document ID authorized and logged: ${openedDocId}. Fetch file via M25 Documents.`}
                    onDismiss={() => setOpenedDocId(null)}
                  />
                ) : null}
                {attachments.length > 0 ? (
                  <div className="hdk-table-wrap">
                    <table className="hdk-table">
                      <thead>
                        <tr>
                          <th>Document</th>
                          <th>Visibility</th>
                          <th>Classification</th>
                          <th>Note</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attachments.map((a) => (
                          <tr key={a.id}>
                            <td className="hdk-mono">{formatShortId(a.document_id)}</td>
                            <td>
                              <StatusPill status={a.visibility} />
                            </td>
                            <td>
                              <StatusPill status={a.classification} />
                            </td>
                            <td>{a.note ?? "—"}</td>
                            <td>
                              <div className="hdk-actions">
                                <button
                                  type="button"
                                  className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction("Logged attachment access.", async () => {
                                      const res = await hdkApi.attachmentDocument(ticket.id, a.id);
                                      setOpenedDocId(res.document_id);
                                    })
                                  }
                                >
                                  Open Ref
                                </button>
                                <button
                                  type="button"
                                  className="hdk-btn hdk-btn-danger hdk-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction("Removed attachment reference.", () => hdkApi.removeAttachment(ticket.id, a.id))
                                  }
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState message="No attachments linked to this ticket." />
                )}

                {caps.canWorkTickets ? (
                  <form
                    className="hdk-form-grid"
                    style={{ marginTop: 12 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!docId.trim()) return;
                      void runAction("Linked M25 document attachment.", async () => {
                        await hdkApi.addAttachment(ticket.id, {
                          document_id: docId.trim(),
                          visibility: docVis,
                          classification: docClass,
                          note: docNote.trim() || undefined,
                        });
                        setDocId("");
                        setDocNote("");
                      });
                    }}
                  >
                    <input className="hdk-input hdk-mono" placeholder="M25 Document UUID" value={docId} onChange={(e) => setDocId(e.target.value)} />
                    <select className="hdk-select" value={docVis} onChange={(e) => setDocVis(e.target.value as "requester" | "internal")}>
                      <option value="internal">Internal Only</option>
                      <option value="requester">Requester Visible</option>
                    </select>
                    <select className="hdk-select" value={docClass} onChange={(e) => setDocClass(e.target.value as typeof docClass)}>
                      <option value="attachment">Attachment</option>
                      <option value="evidence">Evidence</option>
                      <option value="resolution">Resolution</option>
                      <option value="restricted">Restricted (Doc Reviewer / Admin)</option>
                    </select>
                    <input className="hdk-input" placeholder="Note (optional)" value={docNote} onChange={(e) => setDocNote(e.target.value)} />
                    <button type="submit" className="hdk-btn hdk-btn-secondary hdk-btn-sm" disabled={busy || !docId.trim()}>
                      + Attach M25 Doc
                    </button>
                  </form>
                ) : null}
              </GlassCard>

              <GlassCard title={`Cross-Module Specialist References (${refs.length})`}>
                <p className="hdk-muted" style={{ marginTop: 0 }}>
                  Read-only pointers to M23 Facilities, M36 IT Assets, M15 Transport, M17 Vendors/Assets, or M37 Compliance. A specialist record&apos;s status never resolves this ticket. M22 Medical and M34 Safeguarding are refused.
                </p>
                {refs.length > 0 ? (
                  <div className="hdk-table-wrap">
                    <table className="hdk-table">
                      <thead>
                        <tr>
                          <th>Module</th>
                          <th>Type</th>
                          <th>Record ID</th>
                          <th>Relation</th>
                          <th>External Status (Read-Only)</th>
                          <th>Back-Ref</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {refs.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <strong>{r.module}</strong>
                            </td>
                            <td>{formatLabel(r.ref_type)}</td>
                            <td className="hdk-mono">{formatShortId(r.ref_id)}</td>
                            <td>{formatLabel(r.relation)}</td>
                            <td>
                              <StatusPill status={r.external_status ?? "read_only"} />
                            </td>
                            <td>{r.back_ref_status ? <StatusPill status={r.back_ref_status} /> : "—"}</td>
                            <td>
                              <button
                                type="button"
                                className="hdk-btn hdk-btn-danger hdk-btn-sm"
                                disabled={busy}
                                onClick={() => void runAction("Removed cross-module reference.", () => hdkApi.endRef(r.id))}
                              >
                                Unlink
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState message="No specialist module references linked." />
                )}

                {caps.canWorkTickets ? (
                  <form
                    className="hdk-form-grid"
                    style={{ marginTop: 12 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!refId.trim()) return;
                      void runAction(`Linked ${refModule} reference.`, async () => {
                        await hdkApi.addRef(ticket.id, {
                          module: refModule,
                          ref_type: refType,
                          ref_id: refId.trim(),
                          relation: refRelation,
                        });
                        setRefId("");
                      });
                    }}
                  >
                    <select className="hdk-select" value={refModule} onChange={(e) => setRefModule(e.target.value as HdkRefModule)}>
                      {HDK_REF_MODULES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <select className="hdk-select" value={refType} onChange={(e) => setRefType(e.target.value as HdkRefType)}>
                      {HDK_REF_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {formatLabel(rt)}
                        </option>
                      ))}
                    </select>
                    <input className="hdk-input hdk-mono" placeholder="Target Record UUID" value={refId} onChange={(e) => setRefId(e.target.value)} />
                    <select className="hdk-select" value={refRelation} onChange={(e) => setRefRelation(e.target.value as typeof refRelation)}>
                      <option value="routed_to">Routed To</option>
                      <option value="related">Related</option>
                      <option value="originated_from">Originated From</option>
                      <option value="caused_by">Caused By</option>
                    </select>
                    <button type="submit" className="hdk-btn hdk-btn-secondary hdk-btn-sm" disabled={busy || !refId.trim()}>
                      + Link Record
                    </button>
                  </form>
                ) : null}
              </GlassCard>
            </div>

            <div className="hdk-stack">
              <GlassCard title="Operations & State Transitions">
                <div className="hdk-stack">
                  <div className="hdk-actions">
                    {ticket.status === "submitted" && caps.canWorkTickets ? (
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-primary hdk-btn-sm"
                        disabled={busy}
                        onClick={() => void runAction("Ticket acknowledged.", () => hdkApi.acknowledgeTicket(ticket.id, ticket.version))}
                      >
                        Acknowledge
                      </button>
                    ) : null}
                    {!ticket.assigned_to && caps.canWorkTickets ? (
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-gold hdk-btn-sm"
                        disabled={busy}
                        onClick={() => void runAction("Ticket claimed.", () => hdkApi.takeTicket(ticket.id, ticket.version))}
                      >
                        Take Ticket
                      </button>
                    ) : null}
                    {ticket.status === "resolved" && caps.canAssignAndEscalate ? (
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                        disabled={busy}
                        onClick={() => void runAction("Ticket closed.", () => hdkApi.closeTicket(ticket.id, ticket.version))}
                      >
                        Close Ticket
                      </button>
                    ) : null}
                  </div>

                  {caps.canTriageAndRaiseOnBehalf ? (
                    <div className="hdk-subpanel">
                      <h4 className="hdk-subtitle">Triage & Routing</h4>
                      <select className="hdk-select" value={triagePriority} onChange={(e) => setTriagePriority(e.target.value as HdkPriority)}>
                        {HDK_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            Priority: {formatLabel(p)}
                          </option>
                        ))}
                      </select>
                      <select className="hdk-select" value={triageUrgency} onChange={(e) => setTriageUrgency(e.target.value as "low" | "medium" | "high")}>
                        <option value="low">Urgency: Low</option>
                        <option value="medium">Urgency: Medium</option>
                        <option value="high">Urgency: High</option>
                      </select>
                      <select className="hdk-select" value={triageQueueId} onChange={(e) => setTriageQueueId(e.target.value)}>
                        <option value="">Keep Current Queue</option>
                        {queues.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction("Ticket triaged.", () =>
                            hdkApi.triageTicket(ticket.id, {
                              expected_version: ticket.version,
                              priority: triagePriority,
                              urgency: triageUrgency,
                              queue_id: triageQueueId || undefined,
                            }),
                          )
                        }
                      >
                        Apply Triage
                      </button>
                    </div>
                  ) : null}

                  {caps.canAssignAndEscalate ? (
                    <div className="hdk-subpanel">
                      <h4 className="hdk-subtitle">Assign / Reassign</h4>
                      <input
                        className="hdk-input hdk-mono"
                        placeholder="Agent UUID (blank for least-loaded)"
                        value={assignUserId}
                        onChange={(e) => setAssignUserId(e.target.value)}
                      />
                      <input
                        className="hdk-input"
                        placeholder="Reason (optional)"
                        value={assignReason}
                        onChange={(e) => setAssignReason(e.target.value)}
                      />
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction("Assignment updated.", () =>
                            hdkApi.assignTicket(ticket.id, {
                              expected_version: ticket.version,
                              user_id: assignUserId.trim() || undefined,
                              reason: assignReason.trim() || undefined,
                            }),
                          )
                        }
                      >
                        Assign Agent
                      </button>
                    </div>
                  ) : null}

                  {caps.canWorkTickets ? (
                    <div className="hdk-subpanel">
                      <h4 className="hdk-subtitle">Work Status (Pause / Resume SLA)</h4>
                      <select className="hdk-select" value={waitStatus} onChange={(e) => setWaitStatus(e.target.value as typeof waitStatus)}>
                        <option value="in_progress">In Progress</option>
                        <option value="awaiting_requester">Awaiting Requester (Pauses SLA)</option>
                        <option value="awaiting_third_party">Awaiting Third Party</option>
                      </select>
                      <input className="hdk-input" placeholder="Status note (optional)" value={waitNote} onChange={(e) => setWaitNote(e.target.value)} />
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(`Moved ticket to ${formatLabel(waitStatus)}.`, () =>
                            hdkApi.setTicketStatus(ticket.id, {
                              expected_version: ticket.version,
                              to: waitStatus,
                              note: waitNote.trim() || undefined,
                            }),
                          )
                        }
                      >
                        Update Status
                      </button>
                    </div>
                  ) : null}

                  {caps.canWorkTickets ? (
                    <div className="hdk-subpanel">
                      <h4 className="hdk-subtitle">Resolve Ticket</h4>
                      <select className="hdk-select" value={resCode} onChange={(e) => setResCode(e.target.value as HdkResolutionCode)}>
                        {HDK_RESOLUTION_CODES.map((c) => (
                          <option key={c} value={c}>
                            {formatLabel(c)}
                          </option>
                        ))}
                      </select>
                      <textarea
                        className="hdk-textarea"
                        rows={2}
                        placeholder="Resolution summary (requester-visible)…"
                        value={resSummary}
                        onChange={(e) => setResSummary(e.target.value)}
                      />
                      <button
                        type="button"
                        className="hdk-btn hdk-btn-primary hdk-btn-sm"
                        disabled={busy || resSummary.trim().length < 3}
                        onClick={() =>
                          void runAction("Ticket resolved.", async () => {
                            await hdkApi.resolveTicket(ticket.id, {
                              expected_version: ticket.version,
                              resolution_code: resCode,
                              resolution_summary: resSummary.trim(),
                            });
                            setResSummary("");
                          })
                        }
                      >
                        Resolve
                      </button>
                    </div>
                  ) : null}

                  <div className="hdk-subpanel">
                    <h4 className="hdk-subtitle">Governance, Escalation & Exceptions</h4>
                    <input
                      className="hdk-input"
                      placeholder="Mandatory reason (min 3 chars)"
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                    />
                    <div className="hdk-actions">
                      {caps.canWorkTickets ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                          disabled={busy || reasonInput.trim().length < 3}
                          onClick={() =>
                            void runAction("Approval requested.", () =>
                              hdkApi.requestApproval(ticket.id, { expected_version: ticket.version, reason: reasonInput.trim() }),
                            )
                          }
                        >
                          Request Approval
                        </button>
                      ) : null}
                      {caps.canAssignAndEscalate ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-gold hdk-btn-sm"
                          disabled={busy || reasonInput.trim().length < 3}
                          onClick={() =>
                            void runAction("Escalated ticket (in-app notices queued).", () =>
                              hdkApi.escalateTicket(ticket.id, { expected_version: ticket.version, reason: reasonInput.trim() }),
                            )
                          }
                        >
                          Escalate
                        </button>
                      ) : null}
                      {caps.canManageCatalogueAndSla ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                          disabled={busy || reasonInput.trim().length < 3}
                          onClick={() =>
                            void runAction("SLA recalculated and audited.", () =>
                              hdkApi.recalculateSla(ticket.id, { expected_version: ticket.version, reason: reasonInput.trim() }),
                            )
                          }
                        >
                          Recalculate SLA
                        </button>
                      ) : null}
                      {caps.canWorkTickets ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                          disabled={busy || reasonInput.trim().length < 3}
                          onClick={() =>
                            void runAction("Ticket reopened.", () =>
                              hdkApi.reopenTicket(ticket.id, { expected_version: ticket.version, reason: reasonInput.trim() }),
                            )
                          }
                        >
                          Reopen
                        </button>
                      ) : null}
                      {caps.canTriageAndRaiseOnBehalf ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-danger hdk-btn-sm"
                          disabled={busy || reasonInput.trim().length < 3}
                          onClick={() =>
                            void runAction("Ticket cancelled.", () =>
                              hdkApi.cancelTicket(ticket.id, { expected_version: ticket.version, reason: reasonInput.trim() }),
                            )
                          }
                        >
                          Cancel
                        </button>
                      ) : null}
                    </div>
                    {caps.canTriageAndRaiseOnBehalf ? (
                      <div className="hdk-actions" style={{ marginTop: 6 }}>
                        <input
                          className="hdk-input hdk-mono"
                          placeholder="Original Ticket UUID (mark duplicate)"
                          value={dupOfId}
                          onChange={(e) => setDupOfId(e.target.value)}
                        />
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-danger hdk-btn-sm"
                          disabled={busy || !dupOfId.trim()}
                          onClick={() =>
                            void runAction("Marked as duplicate.", () =>
                              hdkApi.duplicateTicket(ticket.id, { expected_version: ticket.version, duplicate_of: dupOfId.trim() }),
                            )
                          }
                        >
                          Mark Duplicate
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </GlassCard>

              <GlassCard title={`Activity Timeline (${detail?.timeline.length ?? 0})`}>
                {detail && detail.timeline.length > 0 ? (
                  <div className="hdk-stack" style={{ gap: 8 }}>
                    {detail.timeline.map((ev, i) => (
                      <div key={i} className="hdk-subpanel" style={{ padding: "8px 12px", gap: 4 }}>
                        <div className="hdk-actions" style={{ justifyContent: "space-between" }}>
                          <strong style={{ fontSize: 12.5 }}>{formatLabel(ev.kind)}</strong>
                          <span className="hdk-muted hdk-tabular">{formatDateTime(ev.at)}</span>
                        </div>
                        {ev.from || ev.to ? (
                          <div className="hdk-muted">
                            {ev.from ? `${ev.from} → ` : ""}
                            {ev.to ?? ""}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState message="No timeline events recorded." />
                )}
              </GlassCard>
            </div>
          </div>
        </>
      ) : !loading ? (
        <EmptyState message="This ticket could not be loaded or is outside your authorised scope." />
      ) : null}
    </div>
  );
}
