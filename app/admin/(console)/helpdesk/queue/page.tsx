"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Banner,
  EmptyState,
  GlassCard,
  PageHero,
  PriorityBadge,
  SlaBadge,
  StatusPill,
} from "../_components/HelpdeskUI";
import {
  HDK_PRIORITIES,
  HDK_TICKET_STATUSES,
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  makeHdkIdempotencyKey,
  type HdkCategory,
  type HdkMyDuties,
  type HdkPriority,
  type HdkQueue,
  type HdkService,
  type HdkTicket,
  type HdkTicketStatus,
} from "../_lib/api";

export default function HelpdeskQueuePage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [queues, setQueues] = useState<HdkQueue[]>([]);
  const [categories, setCategories] = useState<HdkCategory[]>([]);
  const [services, setServices] = useState<HdkService[]>([]);
  const [tickets, setTickets] = useState<HdkTicket[]>([]);

  // Filters & pagination
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [queueFilter, setQueueFilter] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [campusFilter, setCampusFilter] = useState<string>("");
  const [searchQ, setSearchQ] = useState<string>("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  // Quick assign modal/inline state
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignUserId, setAssignUserId] = useState("");
  const [assignReason, setAssignReason] = useState("");

  // Raise on behalf form
  const [showCreate, setShowCreate] = useState(false);
  const [idemKey, setIdemKey] = useState(() => makeHdkIdempotencyKey("hdk-staff"));
  const [newCampusId, setNewCampusId] = useState("");
  const [newServiceId, setNewServiceId] = useState("");
  const [newRequesterId, setNewRequesterId] = useState("");
  const [newSource, setNewSource] = useState<"staff_entered" | "phone" | "walk_in">("staff_entered");
  const [newPriority, setNewPriority] = useState<HdkPriority>("normal");
  const [newSubject, setNewSubject] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, qRes, cRes, sRes, tRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.queues().catch(() => []),
        hdkApi.categories().catch(() => []),
        hdkApi.services().catch(() => []),
        hdkApi.tickets({
          status: (statusFilter || undefined) as HdkTicketStatus | undefined,
          priority: (priorityFilter || undefined) as HdkPriority | undefined,
          queue_id: queueFilter || undefined,
          category_id: categoryFilter || undefined,
          campus_id: campusFilter || undefined,
          unassigned: unassignedOnly ? "true" : undefined,
          q: searchQ.trim() || undefined,
          limit,
          offset,
        }),
      ]);
      setMe(myRes);
      setQueues(qRes);
      setCategories(cRes);
      setServices(sRes);
      setTickets(tRes.rows ?? []);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load ticket queue.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, queueFilter, categoryFilter, campusFilter, unassignedOnly, searchQ, offset]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);
  const queueMap = new Map(queues.map((q) => [q.id, q.name]));

  async function handleTake(ticket: HdkTicket) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.takeTicket(ticket.id, ticket.version);
      setNotice(`Assigned ${ticket.ticket_no} to yourself.`);
      await load();
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Unable to take ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign(ticket: HdkTicket) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.assignTicket(ticket.id, {
        expected_version: ticket.version,
        user_id: assignUserId.trim() || undefined,
        reason: assignReason.trim() || undefined,
      });
      setAssigningId(null);
      setAssignUserId("");
      setAssignReason("");
      setNotice(`Updated assignment for ${ticket.ticket_no}.`);
      await load();
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Unable to assign ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateOnBehalf(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const svc = services.find((s) => s.id === newServiceId);
      const created = await hdkApi.createTicket({
        idempotency_key: idemKey,
        campus_id: newCampusId.trim(),
        service_id: svc?.id || undefined,
        category_id: svc?.category_id || undefined,
        requester_user_id: newRequesterId.trim() || undefined,
        source: newSource,
        priority: newPriority,
        subject: newSubject.trim(),
        description: newDesc.trim() || undefined,
      });
      setNotice(`Ticket ${created.ticket_no} created (${formatLabel(newSource)}).`);
      setNewSubject("");
      setNewDesc("");
      setNewRequesterId("");
      setIdemKey(makeHdkIdempotencyKey("hdk-staff"));
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to create ticket.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Ticket Queue & Triage"
        subtitle="Filter authorised queues, claim unassigned requests, assign agents within campus scope, and raise tickets on behalf of walk-in or phone requesters. Bulk ticket mutations are not exposed by the M38 backend, so each action executes version-checked per ticket."
        actions={
          <>
            {caps.canTriageAndRaiseOnBehalf ? (
              <button type="button" className="hdk-btn hdk-btn-primary" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ Raise Ticket"}
              </button>
            ) : null}
            <button type="button" className="hdk-btn hdk-btn-secondary" onClick={() => void load()} disabled={loading}>
              {loading ? "Loading…" : "Refresh"}
            </button>
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {showCreate && caps.canTriageAndRaiseOnBehalf ? (
        <GlassCard title="Raise Ticket (Staff Entered / Phone / Walk-In)">
          <form className="hdk-form-grid" onSubmit={handleCreateOnBehalf}>
            <label className="hdk-field">
              Campus ID *
              <input className="hdk-input hdk-mono" required value={newCampusId} onChange={(e) => setNewCampusId(e.target.value)} />
            </label>
            <label className="hdk-field">
              Service (optional)
              <select className="hdk-select" value={newServiceId} onChange={(e) => setNewServiceId(e.target.value)}>
                <option value="">None / General</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="hdk-field">
              On Behalf Of User ID (optional)
              <input className="hdk-input hdk-mono" value={newRequesterId} onChange={(e) => setNewRequesterId(e.target.value)} placeholder="Requester UUID" />
            </label>
            <label className="hdk-field">
              Intake Source
              <select className="hdk-select" value={newSource} onChange={(e) => setNewSource(e.target.value as "staff_entered" | "phone" | "walk_in")}>
                <option value="staff_entered">Staff Entered</option>
                <option value="phone">Phone</option>
                <option value="walk_in">Walk-In</option>
              </select>
            </label>
            <label className="hdk-field">
              Priority
              <select className="hdk-select" value={newPriority} onChange={(e) => setNewPriority(e.target.value as HdkPriority)}>
                {HDK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {formatLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <label className="hdk-field hdk-field-full">
              Subject *
              <input className="hdk-input" required minLength={3} value={newSubject} onChange={(e) => setNewSubject(e.target.value)} />
            </label>
            <label className="hdk-field hdk-field-full">
              Description
              <textarea className="hdk-textarea" rows={3} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
            </label>
            <div className="hdk-field-full hdk-actions">
              <button type="submit" className="hdk-btn hdk-btn-primary" disabled={busy}>
                {busy ? "Creating…" : "Create Ticket"}
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="Queue Filters">
        <div className="hdk-form-grid">
          <label className="hdk-field">
            Search
            <input
              className="hdk-input"
              value={searchQ}
              onChange={(e) => {
                setOffset(0);
                setSearchQ(e.target.value);
              }}
              placeholder="Ticket number or subject…"
            />
          </label>
          <label className="hdk-field">
            Queue
            <select
              className="hdk-select"
              value={queueFilter}
              onChange={(e) => {
                setOffset(0);
                setQueueFilter(e.target.value);
              }}
            >
              <option value="">All Authorised Queues</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <label className="hdk-field">
            Status
            <select
              className="hdk-select"
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value);
              }}
            >
              <option value="">All Statuses</option>
              {HDK_TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {formatLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="hdk-field">
            Priority
            <select
              className="hdk-select"
              value={priorityFilter}
              onChange={(e) => {
                setOffset(0);
                setPriorityFilter(e.target.value);
              }}
            >
              <option value="">All Priorities</option>
              {HDK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {formatLabel(p)}
                </option>
              ))}
            </select>
          </label>
          <label className="hdk-field">
            Category
            <select
              className="hdk-select"
              value={categoryFilter}
              onChange={(e) => {
                setOffset(0);
                setCategoryFilter(e.target.value);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatLabel(c.family)})
                </option>
              ))}
            </select>
          </label>
          <label className="hdk-field">
            Campus ID
            <input
              className="hdk-input hdk-mono"
              value={campusFilter}
              onChange={(e) => {
                setOffset(0);
                setCampusFilter(e.target.value);
              }}
              placeholder="UUID"
            />
          </label>
          <label className="hdk-field" style={{ justifyContent: "flex-end" }}>
            <span>
              <input
                type="checkbox"
                checked={unassignedOnly}
                onChange={(e) => {
                  setOffset(0);
                  setUnassignedOnly(e.target.checked);
                }}
              />{" "}
              Unassigned only
            </span>
          </label>
        </div>
      </GlassCard>

      <GlassCard
        title={`Tickets (${tickets.length} on page)`}
        actions={
          <div className="hdk-actions">
            <button
              type="button"
              className="hdk-btn hdk-btn-secondary hdk-btn-sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((o) => Math.max(0, o - limit))}
            >
              ← Prev
            </button>
            <span className="hdk-muted hdk-tabular">Offset {offset}</span>
            <button
              type="button"
              className="hdk-btn hdk-btn-secondary hdk-btn-sm"
              disabled={tickets.length < limit || loading}
              onClick={() => setOffset((o) => o + limit)}
            >
              Next →
            </button>
          </div>
        }
      >
        {tickets.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Subject</th>
                  <th>Queue / Dept</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>SLA</th>
                  <th>Assignee</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="hdk-mono hdk-tabular">
                      <Link href={`/admin/helpdesk/tickets/${t.id}`}>{t.ticket_no}</Link>
                      <div className="hdk-muted">v{t.version}</div>
                    </td>
                    <td>
                      <Link href={`/admin/helpdesk/tickets/${t.id}`} style={{ fontWeight: 600, color: "var(--hdk-deep-navy)" }}>
                        {t.subject}
                      </Link>
                      <div className="hdk-muted hdk-tabular">{formatDateTime(t.created_at)}</div>
                    </td>
                    <td>
                      <div>{t.queue_id ? queueMap.get(t.queue_id) ?? formatShortId(t.queue_id) : "Unrouted"}</div>
                      {t.department ? <div className="hdk-muted">{t.department}</div> : null}
                    </td>
                    <td>
                      <StatusPill status={t.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td>
                      <SlaBadge state={t.sla?.resolution ?? t.sla?.first_response ?? null} />
                    </td>
                    <td className="hdk-mono">{t.assigned_to ? formatShortId(t.assigned_to) : "Unassigned"}</td>
                    <td>
                      <div className="hdk-actions">
                        <Link href={`/admin/helpdesk/tickets/${t.id}`} className="hdk-btn hdk-btn-secondary hdk-btn-sm">
                          Open
                        </Link>
                        {!t.assigned_to && caps.canWorkTickets ? (
                          <button type="button" className="hdk-btn hdk-btn-gold hdk-btn-sm" disabled={busy} onClick={() => void handleTake(t)}>
                            Take
                          </button>
                        ) : null}
                        {caps.canAssignAndEscalate ? (
                          <button
                            type="button"
                            className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                            onClick={() => setAssigningId((cur) => (cur === t.id ? null : t.id))}
                          >
                            Assign
                          </button>
                        ) : null}
                      </div>
                      {assigningId === t.id ? (
                        <div className="hdk-subpanel" style={{ marginTop: 8 }}>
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
                          <button type="button" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy} onClick={() => void handleAssign(t)}>
                            Confirm Assign
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message={loading ? "Loading queue…" : "No tickets match the current filters."} />
        )}
      </GlassCard>
    </div>
  );
}
