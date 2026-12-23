"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, MessageSquarePlus, Plus, RefreshCw, ShieldAlert, UserCheck, Wrench, X } from "lucide-react";
import {
  FACILITY_CATEGORIES,
  availableTransitionsFor,
  canApproveWorkOrder,
  canAssignWorkOrder,
  facilitiesApi,
  formatPaiseInr,
  generateIdempotencyKey,
  isUuid,
  rupeesToPaise,
  type FacilityCategory,
  type FacilityLocation,
  type FacilityPriority,
  type FacilityTeam,
  type FacilityVendor,
  type WorkOrder,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  formatFacDate,
  formatFacDateTime,
  statusTone,
} from "../_components/FacilitiesUI";

export default function WorkOrdersConsole() {
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [selected, setSelected] = useState<WorkOrder | null>(null);
  const [locations, setLocations] = useState<FacilityLocation[]>([]);
  const [teams, setTeams] = useState<FacilityTeam[]>([]);
  const [vendors, setVendors] = useState<FacilityVendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const [mineOnly, setMineOnly] = useState(false);

  // Create WO form
  const [woTitle, setWoTitle] = useState("");
  const [woCategory, setWoCategory] = useState<FacilityCategory>("electrical");
  const [woPriority, setWoPriority] = useState<FacilityPriority>("normal");
  const [woKind, setWoKind] = useState<"corrective" | "preventive" | "inspection">("corrective");
  const [woLocationId, setWoLocationId] = useState("");
  const [woAssetId, setWoAssetId] = useState("");
  const [woVendorId, setWoVendorId] = useState("");
  const [woEstCostRs, setWoEstCostRs] = useState("");
  const [woDueBy, setWoDueBy] = useState("");
  const [woSafetyCritical, setWoSafetyCritical] = useState(false);
  const [woDescription, setWoDescription] = useState("");

  // Selected WO actions
  const [approvalNote, setApprovalNote] = useState("");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignTeamId, setAssignTeamId] = useState("");
  const [assignVendorId, setAssignVendorId] = useState("");
  const [transitionNote, setTransitionNote] = useState("");
  const [warrantyClaim, setWarrantyClaim] = useState(false);
  const [newNote, setNewNote] = useState("");

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilitiesApi.workOrders.list({
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        open_only: openOnly ? "true" : undefined,
        mine: mineOnly ? "true" : undefined,
        limit: 100,
      });
      setOrders(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, openOnly, mineOnly]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [woRes, locRes, teamRes, vendorRes] = await Promise.all([
          facilitiesApi.workOrders.list({ open_only: "true", limit: 100 }),
          facilitiesApi.locations.list({ limit: 100 }).catch(() => ({ items: [] as FacilityLocation[] })),
          facilitiesApi.teams.list().catch(() => ({ items: [] as FacilityTeam[] })),
          facilitiesApi.vendors.list().catch(() => ({ items: [] as FacilityVendor[] })),
        ]);
        if (!active) return;
        setOrders(woRes.items ?? []);
        setLocations(locRes.items ?? []);
        setTeams(teamRes.items ?? []);
        setVendors(vendorRes.items ?? []);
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

  const inspectOrder = async (id: string) => {
    setError(null);
    try {
      const detail = await facilitiesApi.workOrders.get(id);
      setSelected(detail);
      setAssignUserId(detail.assigned_user_id ?? "");
      setAssignTeamId(detail.assigned_team_id ?? "");
      setAssignVendorId(detail.vendor_id ?? "");
    } catch (err) {
      setError(err);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("wo"),
        kind: woKind,
        category: woCategory,
        priority: woPriority,
        title: woTitle.trim(),
        safety_critical: woSafetyCritical,
        estimated_cost_paise: rupeesToPaise(woEstCostRs),
      };
      if (woLocationId.trim() && isUuid(woLocationId)) body.location_id = woLocationId.trim();
      if (woAssetId.trim() && isUuid(woAssetId)) body.asset_id = woAssetId.trim();
      if (woVendorId.trim() && isUuid(woVendorId)) body.vendor_id = woVendorId.trim();
      if (woDueBy.trim()) body.due_by = woDueBy.trim();
      if (woDescription.trim()) body.description = woDescription.trim();

      const created = await facilitiesApi.workOrders.create(body);
      setNotice(`Work order ${created.wo_no} created (${created.status.replace(/_/g, " ")}).`);
      setWoTitle("");
      setWoDescription("");
      setWoAssetId("");
      setWoEstCostRs("");
      setWoSafetyCritical(false);
      await loadOrders();
      await inspectOrder(created.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (decision: "approve" | "reject") => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.workOrders.approve(selected.id, {
        decision,
        note: approvalNote.trim() || undefined,
      });
      setNotice(`Work order ${selected.wo_no} ${decision === "approve" ? "approved" : "rejected"}.`);
      setApprovalNote("");
      await inspectOrder(selected.id);
      await loadOrders();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        expected_version: selected.version,
      };
      if (assignUserId.trim() && isUuid(assignUserId)) body.assigned_user_id = assignUserId.trim();
      if (assignTeamId.trim() && isUuid(assignTeamId)) body.assigned_team_id = assignTeamId.trim();
      if (assignVendorId.trim() && isUuid(assignVendorId)) body.vendor_id = assignVendorId.trim();

      await facilitiesApi.workOrders.assign(selected.id, body);
      setNotice(`Work order ${selected.wo_no} assignment updated.`);
      await inspectOrder(selected.id);
      await loadOrders();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (action: "start" | "hold" | "resume" | "complete" | "close" | "reopen" | "cancel") => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        action,
        expected_version: selected.version,
      };
      if (transitionNote.trim()) body.note = transitionNote.trim();
      if (action === "complete" && warrantyClaim) body.warranty_claim = true;

      await facilitiesApi.workOrders.transition(selected.id, body);
      setNotice(`Work order ${selected.wo_no} transitioned via "${action}".`);
      setTransitionNote("");
      setWarrantyClaim(false);
      await inspectOrder(selected.id);
      await loadOrders();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newNote.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.workOrders.addNote(selected.id, newNote.trim());
      setNotice("Work log note appended.");
      setNewNote("");
      await inspectOrder(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const transitions = selected ? availableTransitionsFor(selected.access, selected.status) : [];

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <Wrench size={13} aria-hidden />
              Execution &amp; Optimistic Locking
            </span>
            <h1 className="fac-hero-title fac-display">Work Orders</h1>
            <p className="fac-hero-subtitle">
              Create, approve, assign technicians or approved M17 contractors, and manage lifecycle transitions with
              version-checked concurrency and role-scoped visibility.
            </p>
          </div>
        </div>
      </section>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice error={error} onRetry={() => void loadOrders()} />

      <div className="fac-grid-2">
        <section className="fac-card">
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display">Work Order Queue</h2>
              <p className="fac-card-desc">Click a work order to inspect status, assignments, parts, costs, and transitions.</p>
            </div>
            <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadOrders()}>
              <RefreshCw size={14} aria-hidden />
              Refresh
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            <select
              className="fac-select"
              style={{ width: "auto" }}
              aria-label="Status filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="pending_approval">Pending approval</option>
              <option value="approved">Approved</option>
              <option value="assigned">Assigned</option>
              <option value="in_progress">In progress</option>
              <option value="on_hold">On hold</option>
              <option value="completed">Completed</option>
              <option value="closed">Closed</option>
            </select>
            <select
              className="fac-select"
              style={{ width: "auto" }}
              aria-label="Priority filter"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="">All priorities</option>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <label className="fac-checkbox-row">
              <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
              Open only
            </label>
            <label className="fac-checkbox-row">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
              Assigned to me
            </label>
          </div>

          {loading ? (
            <div className="fac-skeleton" style={{ height: 190 }} />
          ) : orders.length === 0 ? (
            <FacEmptyState
              icon={<Wrench size={22} aria-hidden />}
              title="No work orders match"
              description="Adjust your filters or raise a new corrective or preventive work order."
            />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>WO #</th>
                    <th>Title</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((wo) => (
                    <tr
                      key={wo.id}
                      style={{ cursor: "pointer", background: selected?.id === wo.id ? "rgba(210,166,74,0.08)" : undefined }}
                      onClick={() => void inspectOrder(wo.id)}
                    >
                      <td className="fac-tabular" style={{ fontWeight: 700, color: "var(--fac-navy)", whiteSpace: "nowrap" }}>
                        {wo.wo_no}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{wo.title}</div>
                        <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.2rem" }}>
                          {wo.emergency ? <FacBadge tone="coral">Emergency</FacBadge> : null}
                          {wo.safety_critical ? <FacBadge tone="amber">Safety</FacBadge> : null}
                        </div>
                      </td>
                      <td>
                        <FacBadge tone={statusTone(wo.priority)}>{wo.priority}</FacBadge>
                      </td>
                      <td>
                        <FacBadge tone={statusTone(wo.status)}>{wo.status.replace(/_/g, " ")}</FacBadge>
                      </td>
                      <td className="fac-tabular" style={{ whiteSpace: "nowrap" }}>
                        {formatFacDate(wo.due_by)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
          {selected ? (
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">{selected.wo_no}</h2>
                  <p className="fac-card-desc">
                    {selected.title} · v{selected.version} · Est. {formatPaiseInr(selected.estimated_cost_paise)}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {selected.access ? <FacBadge tone="navy">Access: {selected.access}</FacBadge> : null}
                  <FacBadge tone={statusTone(selected.status)}>{selected.status.replace(/_/g, " ")}</FacBadge>
                </div>
              </div>

              {selected.emergency && !selected.emergency_reviewed_at ? (
                <FacBanner tone="danger" title="Emergency review required">
                  Principal emergency review is required before this work order can be closed.
                </FacBanner>
              ) : null}

              {canApproveWorkOrder(selected.access, selected.status) ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", padding: "0.8rem", borderRadius: "0.8rem", background: "var(--fac-surface-warm)", border: "1px solid var(--fac-border)" }}>
                  <div className="fac-label">Principal / Manager Approval (Separation-of-Duties Enforced)</div>
                  <input
                    className="fac-input"
                    placeholder="Approval or rejection note (optional)"
                    value={approvalNote}
                    onChange={(e) => setApprovalNote(e.target.value)}
                  />
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting} onClick={() => void handleApprove("approve")}>
                      <Check size={14} aria-hidden />
                      Approve WO
                    </button>
                    <button type="button" className="fac-btn fac-btn-danger fac-btn-sm" disabled={submitting} onClick={() => void handleApprove("reject")}>
                      <X size={14} aria-hidden />
                      Reject WO
                    </button>
                  </div>
                </div>
              ) : null}

              {canAssignWorkOrder(selected.access, selected.status) ? (
                <form onSubmit={(e) => void handleAssign(e)} className="fac-form-grid">
                  <div className="fac-field">
                    <label className="fac-label" htmlFor="wo-assign-user">
                      Technician UUID
                    </label>
                    <input
                      id="wo-assign-user"
                      className="fac-input"
                      placeholder="User UUID (optional)"
                      value={assignUserId}
                      onChange={(e) => setAssignUserId(e.target.value)}
                    />
                  </div>
                  <div className="fac-field">
                    <label className="fac-label" htmlFor="wo-assign-team">
                      Maintenance Team
                    </label>
                    <select id="wo-assign-team" className="fac-select" value={assignTeamId} onChange={(e) => setAssignTeamId(e.target.value)}>
                      <option value="">No team</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="fac-field">
                    <label className="fac-label" htmlFor="wo-assign-vendor">
                      Approved M17 Contractor
                    </label>
                    <select id="wo-assign-vendor" className="fac-select" value={assignVendorId} onChange={(e) => setAssignVendorId(e.target.value)}>
                      <option value="">In-house</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="fac-field" style={{ justifyContent: "flex-end" }}>
                    <button type="submit" className="fac-btn fac-btn-secondary fac-btn-sm" disabled={submitting}>
                      <UserCheck size={14} aria-hidden />
                      Save Assignment (v{selected.version})
                    </button>
                  </div>
                </form>
              ) : null}

              {transitions.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.75rem" }}>
                  <div className="fac-label">Lifecycle Transitions</div>
                  <input
                    className="fac-input"
                    placeholder="Transition note / completion summary (optional)"
                    value={transitionNote}
                    onChange={(e) => setTransitionNote(e.target.value)}
                  />
                  {transitions.includes("complete") ? (
                    <label className="fac-checkbox-row">
                      <input type="checkbox" checked={warrantyClaim} onChange={(e) => setWarrantyClaim(e.target.checked)} />
                      Mark completion as warranty claim
                    </label>
                  ) : null}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                    {transitions.map((act) => (
                      <button
                        key={act}
                        type="button"
                        className={`fac-btn fac-btn-sm ${act === "cancel" ? "fac-btn-danger" : act === "complete" || act === "close" ? "fac-btn-primary" : "fac-btn-secondary"}`}
                        disabled={submitting}
                        onClick={() => void handleTransition(act)}
                      >
                        {act}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {selected.access === "contractor" && selected.my_costs ? (
                <div>
                  <div className="fac-label" style={{ marginBottom: "0.35rem" }}>
                    My Contractor Invoices ({selected.my_costs.length})
                  </div>
                  {selected.my_costs.map((c) => (
                    <div key={c.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", padding: "0.25rem 0" }}>
                      <span>{c.invoice_ref || "Invoice"}</span>
                      <span className="fac-tabular">
                        {formatPaiseInr(c.amount_paise)} · <FacBadge tone={statusTone(c.status)}>{c.status}</FacBadge>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              <form onSubmit={(e) => void handleAddNote(e)} style={{ display: "flex", gap: "0.5rem", borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.75rem" }}>
                <input
                  className="fac-input"
                  placeholder="Append immutable work log note…"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <button type="submit" className="fac-btn fac-btn-secondary fac-btn-sm" disabled={submitting || !newNote.trim()}>
                  <MessageSquarePlus size={14} aria-hidden />
                  Add Note
                </button>
              </form>

              {selected.events && selected.events.length > 0 ? (
                <div style={{ fontSize: "0.79rem", color: "var(--fac-muted)", display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                  <div className="fac-label">Activity Trail</div>
                  {selected.events.slice(0, 5).map((ev, idx) => (
                    <div key={`${ev.at}-${idx}`} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <span style={{ color: "var(--fac-ink)", fontWeight: 600 }}>{ev.kind.replace(/_/g, " ")}</span>
                      <span>{formatFacDateTime(ev.at)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">
                  <Plus size={16} aria-hidden />
                  Create Work Order
                </h2>
                <p className="fac-card-desc">
                  Safety-critical, contractor-assigned, or above-threshold work orders automatically route for principal approval.
                </p>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="fac-form-grid">
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="wo-title">
                  Work Order Title *
                </label>
                <input
                  id="wo-title"
                  className="fac-input"
                  required
                  placeholder="Replace MCB breaker panel in Block B"
                  value={woTitle}
                  onChange={(e) => setWoTitle(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-kind">
                  Kind
                </label>
                <select
                  id="wo-kind"
                  className="fac-select"
                  value={woKind}
                  onChange={(e) => setWoKind(e.target.value as "corrective" | "preventive" | "inspection")}
                >
                  <option value="corrective">Corrective</option>
                  <option value="preventive">Preventive</option>
                  <option value="inspection">Inspection</option>
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-cat">
                  Category
                </label>
                <select id="wo-cat" className="fac-select" value={woCategory} onChange={(e) => setWoCategory(e.target.value as FacilityCategory)}>
                  {FACILITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-prio">
                  Priority
                </label>
                <select id="wo-prio" className="fac-select" value={woPriority} onChange={(e) => setWoPriority(e.target.value as FacilityPriority)}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-est">
                  Estimated Cost (₹)
                </label>
                <input
                  id="wo-est"
                  type="number"
                  min={0}
                  step="0.01"
                  className="fac-input"
                  placeholder="8500"
                  value={woEstCostRs}
                  onChange={(e) => setWoEstCostRs(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-loc">
                  Location
                </label>
                <select id="wo-loc" className="fac-select" value={woLocationId} onChange={(e) => setWoLocationId(e.target.value)}>
                  <option value="">Optional location</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-vendor">
                  Vendor / Contractor
                </label>
                <select id="wo-vendor" className="fac-select" value={woVendorId} onChange={(e) => setWoVendorId(e.target.value)}>
                  <option value="">In-house</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-due">
                  Due Date
                </label>
                <input id="wo-due" type="date" className="fac-input" value={woDueBy} onChange={(e) => setWoDueBy(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="wo-asset">
                  M17 Asset UUID (optional)
                </label>
                <input id="wo-asset" className="fac-input" placeholder="Asset UUID" value={woAssetId} onChange={(e) => setWoAssetId(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="wo-desc">
                  Scope of Work
                </label>
                <textarea id="wo-desc" className="fac-textarea" placeholder="Parts, isolation instructions, or access notes…" value={woDescription} onChange={(e) => setWoDescription(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-checkbox-row">
                  <input type="checkbox" checked={woSafetyCritical} onChange={(e) => setWoSafetyCritical(e.target.checked)} />
                  <ShieldAlert size={14} aria-hidden />
                  Safety-critical work order (requires principal approval)
                </label>
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Create Work Order
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
