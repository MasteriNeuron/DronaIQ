"use client";

import { useCallback, useEffect, useState } from "react";
import "../../admin/(console)/helpdesk/helpdesk.css";
import {
  Banner,
  ChannelBoundaryBanner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../../admin/(console)/helpdesk/_components/HelpdeskUI";
import {
  HdkApiError,
  formatDateTime,
  formatLabel,
  hdkApi,
  makeHdkIdempotencyKey,
  validateDeclarativeFormData,
  type HdkArticle,
  type HdkAttachment,
  type HdkCategory,
  type HdkDashboard,
  type HdkService,
  type HdkTicket,
  type HdkTicketDetail,
} from "../../admin/(console)/helpdesk/_lib/api";

export default function RequesterHelpdeskPortalPage() {
  const [dash, setDash] = useState<HdkDashboard | null>(null);
  const [categories, setCategories] = useState<HdkCategory[]>([]);
  const [services, setServices] = useState<HdkService[]>([]);
  const [myTickets, setMyTickets] = useState<HdkTicket[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [suggestions, setSuggestions] = useState<HdkArticle[]>([]);

  // New ticket form state (with stable idempotency key per draft)
  const [idemKey, setIdemKey] = useState(() => makeHdkIdempotencyKey("hdk-req"));
  const [campusId, setCampusId] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [affectedStudentId, setAffectedStudentId] = useState("");
  const [formData, setFormData] = useState<Record<string, string | number | boolean>>({});

  // Selected own-ticket detail
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [detail, setDetail] = useState<HdkTicketDetail | null>(null);
  const [attachments, setAttachments] = useState<HdkAttachment[]>([]);
  const [replyBody, setReplyBody] = useState("");
  const [attachDocId, setAttachDocId] = useState("");
  const [attachNote, setAttachNote] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState("");

  const [tab, setTab] = useState<"new" | "mine">("mine");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dRes, cRes, sRes, tRes] = await Promise.all([
        hdkApi.dashboard(),
        hdkApi.categories(),
        hdkApi.services(),
        hdkApi.tickets({ mine: "true", limit: 50, offset: 0 }),
      ]);
      setDash(dRes);
      setCategories(cRes);
      setServices(sRes);
      setMyTickets(tRes.rows ?? []);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Unable to load support portal.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTicketDetail = useCallback(async (ticketId: string) => {
    setError(null);
    try {
      const [d, a] = await Promise.all([hdkApi.ticket(ticketId), hdkApi.attachments(ticketId)]);
      setDetail(d);
      setAttachments(a);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Unable to open this request.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadBase();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadBase]);

  useEffect(() => {
    if (!activeTicketId) return;
    const t = window.setTimeout(() => {
      void loadTicketDetail(activeTicketId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeTicketId, loadTicketDetail]);

  const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;

  useEffect(() => {
    const trimmed = subject.trim();
    if (!selectedServiceId && trimmed.length < 3) {
      const t = window.setTimeout(() => setSuggestions([]), 0);
      return () => window.clearTimeout(t);
    }
    const timer = window.setTimeout(() => {
      void hdkApi
        .suggestArticles({
          service_id: selectedServiceId || undefined,
          category_id: selectedService?.category_id || undefined,
          text: trimmed.length >= 3 ? trimmed : undefined,
        })
        .then((rows) => setSuggestions(rows.slice(0, 5)))
        .catch(() => setSuggestions([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [subject, selectedServiceId, selectedService?.category_id]);

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!campusId.trim()) {
      setError("Campus ID is required.");
      return;
    }
    if (subject.trim().length < 3) {
      setError("Subject must be at least 3 characters.");
      return;
    }
    const formErr = validateDeclarativeFormData(selectedService?.form_schema, formData);
    if (formErr) {
      setError(formErr);
      return;
    }

    setBusy(true);
    try {
      const created = await hdkApi.createTicket({
        idempotency_key: idemKey,
        campus_id: campusId.trim(),
        service_id: selectedService?.id || undefined,
        category_id: selectedService?.category_id || undefined,
        subject: subject.trim(),
        description: description.trim() || undefined,
        form_data: Object.keys(formData).length > 0 ? formData : undefined,
        affected_student_id: affectedStudentId.trim() || undefined,
        source: "portal",
      });
      setNotice(`Support request ${created.ticket_no} submitted. We have notified the support desk in-app.`);
      setSubject("");
      setDescription("");
      setAffectedStudentId("");
      setFormData({});
      setIdemKey(makeHdkIdempotencyKey("hdk-req"));
      await loadBase();
      setActiveTicketId(created.id);
      setTab("mine");
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Failed to submit support request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicketId || !replyBody.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.addMessage(activeTicketId, { kind: "requester_reply", body: replyBody.trim() });
      setReplyBody("");
      setNotice("Reply posted.");
      await loadTicketDetail(activeTicketId);
      await loadBase();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Failed to post reply.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAttachment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicketId || !attachDocId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.addAttachment(activeTicketId, {
        document_id: attachDocId.trim(),
        visibility: "requester",
        classification: "attachment",
        note: attachNote.trim() || undefined,
      });
      setAttachDocId("");
      setAttachNote("");
      setNotice("Attachment linked from M25 Documents.");
      await loadTicketDetail(activeTicketId);
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to attach document.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycle(action: "close" | "reopen" | "cancel") {
    if (!detail) return;
    if ((action === "reopen" || action === "cancel") && actionReason.trim().length < 3) {
      setError("Please provide a brief reason (at least 3 characters).");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "close") {
        await hdkApi.closeTicket(detail.ticket.id, detail.ticket.version);
        setNotice("Ticket confirmed closed.");
      } else if (action === "reopen") {
        await hdkApi.reopenTicket(detail.ticket.id, { expected_version: detail.ticket.version, reason: actionReason.trim() });
        setActionReason("");
        setNotice("Ticket reopened.");
      } else {
        await hdkApi.cancelTicket(detail.ticket.id, { expected_version: detail.ticket.version, reason: actionReason.trim() });
        setActionReason("");
        setNotice("Ticket cancelled.");
      }
      await loadTicketDetail(detail.ticket.id);
      await loadBase();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Action could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRate(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await hdkApi.rateTicket(detail.ticket.id, {
        rating: ratingScore,
        comment: ratingComment.trim() || undefined,
      });
      setNotice("Thank you — your satisfaction rating has been recorded.");
      await loadTicketDetail(detail.ticket.id);
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to submit rating.");
    } finally {
      setBusy(false);
    }
  }

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const requesterKind = dash?.requester_kind ?? null;
  const requesterMessages = (detail?.messages ?? []).filter((m) => m.visibility === "requester");

  return (
    <div className="hdk-shell">
      <div className="hdk-stack">
        <ChannelBoundaryBanner mode="portal" />
        <PageHero
          eyebrow="Self-Service Support Portal"
          title="Campus Helpdesk"
          subtitle="Submit a new support request, track your own tickets, reply to clarifications, and view resolution details. Tickets are strictly private to the requester who opened them — another guardian cannot view your tickets even for the same student."
          actions={
            <div className="hdk-actions">
              <button
                type="button"
                className={`hdk-btn ${tab === "new" ? "hdk-btn-primary" : "hdk-btn-secondary"}`}
                onClick={() => setTab("new")}
              >
                + New Request
              </button>
              <button
                type="button"
                className={`hdk-btn ${tab === "mine" ? "hdk-btn-primary" : "hdk-btn-secondary"}`}
                onClick={() => setTab("mine")}
              >
                My Tickets ({myTickets.length})
              </button>
            </div>
          }
        />

        {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
        {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

        <div className="hdk-kpi-grid">
          <KpiCard label="My Open Requests" value={dash?.mine.open ?? 0} note={`Account type: ${formatLabel(requesterKind)}`} />
          <KpiCard
            label="Awaiting My Reply"
            value={dash?.mine.awaiting_my_reply ?? 0}
            note="Clarifications needing your response"
            accent={(dash?.mine.awaiting_my_reply ?? 0) > 0 ? "gold" : "default"}
          />
          <KpiCard label="Resolved (Last 30d)" value={dash?.mine.resolved_last_30_days ?? 0} accent="success" />
        </div>

        {tab === "new" ? (
          <div className="hdk-split-wide">
            <GlassCard title="Create a Support Request">
              <div className="hdk-stack">
                <div>
                  <h3 className="hdk-subtitle" style={{ marginBottom: 8 }}>
                    1. Choose an eligible service
                  </h3>
                  {services.length > 0 ? (
                    <div className="hdk-service-grid">
                      {services.map((svc) => {
                        const cat = catMap.get(svc.category_id);
                        const selected = svc.id === selectedServiceId;
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            className={`hdk-service-card${selected ? " hdk-service-card-selected" : ""}`}
                            onClick={() => {
                              setSelectedServiceId(svc.id);
                              setFormData({});
                            }}
                          >
                            <div className="hdk-actions" style={{ justifyContent: "space-between", width: "100%" }}>
                              <strong style={{ color: "var(--hdk-deep-navy)" }}>{svc.name}</strong>
                              {svc.approval_required ? <StatusPill status="approval_required" /> : null}
                            </div>
                            <span className="hdk-muted">{cat ? `${cat.name} · ${formatLabel(cat.family)}` : svc.code}</span>
                            {svc.description ? <span style={{ fontSize: 12.5 }}>{svc.description}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState message={loading ? "Loading services…" : "No eligible services are currently published for your account."} />
                  )}
                </div>

                <form className="hdk-form-grid" onSubmit={handleCreateTicket}>
                  <label className="hdk-field">
                    Campus ID (UUID) *
                    <input
                      className="hdk-input hdk-mono"
                      required
                      value={campusId}
                      onChange={(e) => setCampusId(e.target.value)}
                      placeholder="Campus UUID"
                    />
                  </label>
                  {(requesterKind === "guardian" || requesterKind === "student") && (
                    <label className="hdk-field">
                      Student ID (optional, linked child only)
                      <input
                        className="hdk-input hdk-mono"
                        value={affectedStudentId}
                        onChange={(e) => setAffectedStudentId(e.target.value)}
                        placeholder="Student UUID"
                      />
                    </label>
                  )}
                  <label className="hdk-field hdk-field-full">
                    Subject *
                    <input
                      className="hdk-input"
                      required
                      minLength={3}
                      maxLength={160}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Brief summary of what you need help with"
                    />
                  </label>
                  <label className="hdk-field hdk-field-full">
                    Details (do not enter medical or safeguarding information or passwords)
                    <textarea
                      className="hdk-textarea"
                      rows={4}
                      maxLength={4000}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe the request clearly…"
                    />
                  </label>

                  {selectedService?.form_schema && selectedService.form_schema.length > 0 ? (
                    <div className="hdk-field-full hdk-subpanel">
                      <h3 className="hdk-subtitle">Service Details ({selectedService.name})</h3>
                      {selectedService.required_info ? <p className="hdk-muted" style={{ margin: 0 }}>{selectedService.required_info}</p> : null}
                      <div className="hdk-form-grid">
                        {selectedService.form_schema.map((field) => {
                          const val = formData[field.key];
                          if (field.type === "boolean") {
                            return (
                              <label key={field.key} className="hdk-field">
                                <span>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(val)}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                                  />{" "}
                                  {field.label} {field.required ? "*" : ""}
                                </span>
                                {field.help ? <span className="hdk-muted">{field.help}</span> : null}
                              </label>
                            );
                          }
                          if (field.type === "select") {
                            return (
                              <label key={field.key} className="hdk-field">
                                {field.label} {field.required ? "*" : ""}
                                <select
                                  className="hdk-select"
                                  required={field.required}
                                  value={String(val ?? "")}
                                  onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.value }))}
                                >
                                  <option value="">Select…</option>
                                  {(field.options ?? []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                                {field.help ? <span className="hdk-muted">{field.help}</span> : null}
                              </label>
                            );
                          }
                          if (field.type === "longtext") {
                            return (
                              <label key={field.key} className="hdk-field hdk-field-full">
                                {field.label} {field.required ? "*" : ""}
                                <textarea
                                  className="hdk-textarea"
                                  rows={3}
                                  required={field.required}
                                  maxLength={field.max_length}
                                  value={String(val ?? "")}
                                  onChange={(e) => setFormData((prev) => ({ ...prev, [field.key]: e.target.value }))}
                                />
                                {field.help ? <span className="hdk-muted">{field.help}</span> : null}
                              </label>
                            );
                          }
                          return (
                            <label key={field.key} className="hdk-field">
                              {field.label} {field.required ? "*" : ""}
                              <input
                                className="hdk-input"
                                type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                                required={field.required}
                                min={field.min}
                                max={field.max}
                                maxLength={field.max_length}
                                value={val === undefined ? "" : String(val)}
                                onChange={(e) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    [field.key]: field.type === "number" ? Number(e.target.value) : e.target.value,
                                  }))
                                }
                              />
                              {field.help ? <span className="hdk-muted">{field.help}</span> : null}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className="hdk-field-full hdk-actions">
                    <button type="submit" className="hdk-btn hdk-btn-primary" disabled={busy}>
                      {busy ? "Submitting…" : "Submit Support Request"}
                    </button>
                  </div>
                </form>
              </div>
            </GlassCard>

            <GlassCard title="Helpful Knowledge Articles">
              {suggestions.length > 0 ? (
                <div className="hdk-stack">
                  {suggestions.map((art) => (
                    <div key={art.id} className="hdk-subpanel">
                      <strong>{art.title}</strong>
                      <span className="hdk-muted">{formatLabel(art.kind)}</span>
                      {art.body ? <p style={{ margin: 0, fontSize: 13 }}>{art.body.slice(0, 240)}</p> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState message="Start typing your subject or pick a service to see published troubleshooting guides." />
              )}
            </GlassCard>
          </div>
        ) : (
          <div className="hdk-split-wide">
            <GlassCard title="My Support Requests">
              {myTickets.length > 0 ? (
                <div className="hdk-table-wrap">
                  <table className="hdk-table">
                    <thead>
                      <tr>
                        <th>Reference</th>
                        <th>Subject</th>
                        <th>Status</th>
                        <th>Assigned</th>
                        <th>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {myTickets.map((t) => (
                        <tr
                          key={t.id}
                          style={{ cursor: "pointer", background: activeTicketId === t.id ? "rgba(210, 166, 74, 0.1)" : undefined }}
                          onClick={() => setActiveTicketId(t.id)}
                        >
                          <td className="hdk-mono hdk-tabular">{t.ticket_no}</td>
                          <td>{t.subject}</td>
                          <td>
                            <StatusPill status={t.status} />
                          </td>
                          <td>{t.assigned ? "Assigned" : "Pending"}</td>
                          <td className="hdk-tabular">{formatDateTime(t.updated_at ?? t.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState message={loading ? "Loading your requests…" : "You have not submitted any support requests yet."} />
              )}
            </GlassCard>

            <GlassCard title={detail ? `Request ${detail.ticket.ticket_no}` : "Request Details"}>
              {detail ? (
                <div className="hdk-stack">
                  <div className="hdk-actions" style={{ justifyContent: "space-between" }}>
                    <StatusPill status={detail.ticket.status} />
                    <span className="hdk-muted">{detail.ticket.assigned ? "Support team assigned" : "Awaiting assignment"}</span>
                  </div>
                  <div>
                    <h3 className="hdk-subtitle">{detail.ticket.subject}</h3>
                    {detail.ticket.description ? <p className="hdk-msg-body" style={{ marginTop: 6 }}>{detail.ticket.description}</p> : null}
                  </div>

                  {detail.approval?.status === "pending" ? (
                    <Banner kind="warn" message="This request is awaiting formal approval before work can begin." />
                  ) : null}
                  {detail.approval?.status === "rejected" ? (
                    <Banner kind="error" message={`Approval rejected: ${detail.approval.reason ?? "No reason recorded."}`} />
                  ) : null}

                  {detail.ticket.resolution_summary ? (
                    <div className="hdk-subpanel">
                      <strong>Resolution ({formatLabel(detail.ticket.resolution_code)})</strong>
                      <p className="hdk-msg-body">{detail.ticket.resolution_summary}</p>
                    </div>
                  ) : null}

                  <div className="hdk-subpanel">
                    <h4 className="hdk-subtitle">Conversation</h4>
                    {requesterMessages.length > 0 ? (
                      <div className="hdk-msg-list">
                        {requesterMessages.map((m) => (
                          <div key={m.id} className="hdk-msg-public">
                            <div className="hdk-msg-meta">
                              <strong>{m.is_mine ? "You" : formatLabel(m.kind)}</strong>
                              <span className="hdk-tabular">{formatDateTime(m.at)}</span>
                            </div>
                            <p className="hdk-msg-body">{m.body}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="hdk-muted">No replies yet.</span>
                    )}

                    {!["closed", "cancelled"].includes(detail.ticket.status) ? (
                      <form onSubmit={handleReply} className="hdk-stack">
                        <textarea
                          className="hdk-textarea"
                          rows={3}
                          placeholder="Write a reply or respond to a clarification request…"
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                        />
                        <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy || !replyBody.trim()}>
                          Send Reply
                        </button>
                      </form>
                    ) : null}
                  </div>

                  <div className="hdk-subpanel">
                    <h4 className="hdk-subtitle">Attachments (M25 Documents)</h4>
                    {attachments.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                        {attachments.map((a) => (
                          <li key={a.id} className="hdk-mono">
                            Doc {a.document_id.slice(0, 8)}… {a.note ? `— ${a.note}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="hdk-muted">No attachments linked.</span>
                    )}
                    {!["closed", "cancelled"].includes(detail.ticket.status) ? (
                      <form onSubmit={handleAddAttachment} className="hdk-form-grid">
                        <input
                          className="hdk-input hdk-mono"
                          placeholder="M25 Document UUID"
                          value={attachDocId}
                          onChange={(e) => setAttachDocId(e.target.value)}
                        />
                        <input
                          className="hdk-input"
                          placeholder="Short note (optional)"
                          value={attachNote}
                          onChange={(e) => setAttachNote(e.target.value)}
                        />
                        <button type="submit" className="hdk-btn hdk-btn-secondary hdk-btn-sm" disabled={busy || !attachDocId.trim()}>
                          Link Attachment
                        </button>
                      </form>
                    ) : null}
                  </div>

                  <div className="hdk-subpanel">
                    <h4 className="hdk-subtitle">Request Actions</h4>
                    <input
                      className="hdk-input"
                      placeholder="Reason (required to reopen or cancel)"
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                    />
                    <div className="hdk-actions">
                      {detail.ticket.status === "resolved" ? (
                        <button type="button" className="hdk-btn hdk-btn-primary hdk-btn-sm" onClick={() => void handleLifecycle("close")} disabled={busy}>
                          Confirm & Close
                        </button>
                      ) : null}
                      {(detail.ticket.status === "resolved" || detail.ticket.status === "closed") ? (
                        <button type="button" className="hdk-btn hdk-btn-secondary hdk-btn-sm" onClick={() => void handleLifecycle("reopen")} disabled={busy}>
                          Reopen
                        </button>
                      ) : null}
                      {["new", "submitted", "acknowledged", "triaged"].includes(detail.ticket.status) ? (
                        <button type="button" className="hdk-btn hdk-btn-danger hdk-btn-sm" onClick={() => void handleLifecycle("cancel")} disabled={busy}>
                          Cancel Request
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {(detail.ticket.status === "resolved" || detail.ticket.status === "closed") && !detail.rating ? (
                    <form onSubmit={handleRate} className="hdk-subpanel">
                      <h4 className="hdk-subtitle">Rate Resolution (Once per Ticket)</h4>
                      <div className="hdk-form-grid">
                        <select className="hdk-select" value={ratingScore} onChange={(e) => setRatingScore(Number(e.target.value))}>
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} / 5
                            </option>
                          ))}
                        </select>
                        <input
                          className="hdk-input"
                          placeholder="Optional feedback"
                          value={ratingComment}
                          onChange={(e) => setRatingComment(e.target.value)}
                        />
                      </div>
                      <button type="submit" className="hdk-btn hdk-btn-gold hdk-btn-sm" disabled={busy}>
                        Submit Rating
                      </button>
                    </form>
                  ) : detail.rating ? (
                    <Banner kind="info" message={`Your rating: ${detail.rating.rating}/5${detail.rating.comment ? ` — ${detail.rating.comment}` : ""}`} />
                  ) : null}
                </div>
              ) : (
                <EmptyState message="Select one of your tickets on the left to view status, replies, and resolution details." />
              )}
            </GlassCard>
          </div>
        )}
      </div>
    </div>
  );
}
