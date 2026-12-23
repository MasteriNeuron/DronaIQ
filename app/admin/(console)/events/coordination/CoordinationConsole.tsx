"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Check, Compass, IndianRupee, Plus, RefreshCw, ShieldAlert, UserPlus, X } from "lucide-react";
import {
  BUDGET_CATEGORIES,
  RESOURCE_KINDS,
  eventsApi,
  formatPaiseInr,
  generateIdempotencyKey,
  isUuid,
  rupeesToPaise,
  type BudgetCategory,
  type EventBudgetResponse,
  type EventGuest,
  type EventResource,
  type EventSupportRequest,
  type ResourceKind,
  type SchoolEvent,
} from "../_lib/api";
import {
  EvBadge,
  EvBanner,
  EvEmptyState,
  EvErrorNotice,
  formatEvDate,
  formatEvDateTime,
  statusTone,
} from "../_components/EventsUI";

type CoordTab = "resources" | "budget" | "support";

export default function CoordinationConsole() {
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [eventId, setEventId] = useState("");
  const [tab, setTab] = useState<CoordTab>("resources");
  const [resources, setResources] = useState<EventResource[]>([]);
  const [budget, setBudget] = useState<EventBudgetResponse | null>(null);
  const [support, setSupport] = useState<EventSupportRequest[]>([]);
  const [guests, setGuests] = useState<EventGuest[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Resource form
  const [resKind, setResKind] = useState<ResourceKind>("room");
  const [resLabel, setResLabel] = useState("");
  const [resQty, setResQty] = useState("1");
  const [resFacLocId, setResFacLocId] = useState("");
  const [resLibBookId, setResLibBookId] = useState("");
  const [resNote, setResNote] = useState("");
  const [resDecisionNote, setResDecisionNote] = useState("");

  // Budget form
  const [budCat, setBudCat] = useState<BudgetCategory>("venue");
  const [budDesc, setBudDesc] = useState("");
  const [budPlannedRs, setBudPlannedRs] = useState("");
  const [budDecisionNote, setBudDecisionNote] = useState("");
  const [actualLineId, setActualLineId] = useState("");
  const [actualRs, setActualRs] = useState("");

  // Support form (M23 Facilities / M22 Medical)
  const [supKind, setSupKind] = useState<"facilities" | "medical">("facilities");
  const [supLocId, setSupLocId] = useState("");
  const [supCategory, setSupCategory] = useState("other");
  const [supNote, setSupNote] = useState("");

  // Guest form (M21 Reception)
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestOrg, setGuestOrg] = useState("");
  const [guestPurpose, setGuestPurpose] = useState("");

  const loadForEvent = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [resList, budRes, extRes] = await Promise.all([
        eventsApi.resources.list(id).catch(() => ({ items: [] as EventResource[] })),
        eventsApi.budget.get(id).catch(() => null),
        eventsApi.coordination.listSupportAndGuests(id).catch(() => ({ support: [] as EventSupportRequest[], guests: [] as EventGuest[] })),
      ]);
      setResources(resList.items ?? []);
      setBudget(budRes);
      setSupport(extRes.support ?? []);
      setGuests(extRes.guests ?? []);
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
        const res = await eventsApi.events.list();
        if (!active) return;
        const list = res.items ?? [];
        setEvents(list);
        const first = list[0];
        if (first) {
          setEventId(first.id);
          const [resList, budRes, extRes] = await Promise.all([
            eventsApi.resources.list(first.id).catch(() => ({ items: [] as EventResource[] })),
            eventsApi.budget.get(first.id).catch(() => null),
            eventsApi.coordination.listSupportAndGuests(first.id).catch(() => ({ support: [] as EventSupportRequest[], guests: [] as EventGuest[] })),
          ]);
          if (!active) return;
          setResources(resList.items ?? []);
          setBudget(budRes);
          setSupport(extRes.support ?? []);
          setGuests(extRes.guests ?? []);
        }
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

  const handleSelectEvent = (id: string) => {
    setEventId(id);
    setNotice(null);
    if (id) void loadForEvent(id);
  };

  const handleSaveResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: resKind,
        label: resLabel.trim(),
        quantity: Number(resQty) || 1,
      };
      if (resFacLocId.trim() && isUuid(resFacLocId)) body.facility_location_id = resFacLocId.trim();
      if (resLibBookId.trim() && isUuid(resLibBookId)) body.library_book_id = resLibBookId.trim();
      if (resNote.trim()) body.note = resNote.trim();

      await eventsApi.resources.save(eventId, body);
      setNotice(`Resource "${resLabel.trim()}" added.`);
      setResLabel("");
      setResQty("1");
      setResFacLocId("");
      setResLibBookId("");
      setResNote("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResourceDecision = async (rid: string, decision: "confirm" | "reject" | "release") => {
    if (!eventId) return;
    if (decision === "reject" && resDecisionNote.trim().length < 3) {
      setError(new Error("Enter a rejection reason (at least 3 characters) before rejecting a resource."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.resources.decide(eventId, rid, {
        decision,
        note: resDecisionNote.trim() || undefined,
      });
      setNotice(`Resource ${decision === "confirm" ? "confirmed" : decision === "reject" ? "rejected" : "released"}.`);
      setResDecisionNote("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBudgetLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.budget.saveLine(eventId, {
        category: budCat,
        description: budDesc.trim() || undefined,
        planned_paise: rupeesToPaise(budPlannedRs),
      });
      setNotice("Budget line saved.");
      setBudDesc("");
      setBudPlannedRs("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordActual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !isUuid(actualLineId)) {
      setError(new Error("Select an approved budget line to record actual spend."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.budget.saveLine(eventId, {
        id: actualLineId,
        actual_paise: rupeesToPaise(actualRs),
      });
      setNotice("Actual spend recorded against approved budget line.");
      setActualLineId("");
      setActualRs("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBudgetDecision = async (action: "submit" | "approve" | "reject") => {
    if (!eventId) return;
    if (action === "reject" && budDecisionNote.trim().length < 5) {
      setError(new Error("Enter a rejection reason (at least 5 characters) before rejecting a budget."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await eventsApi.budget.decide(eventId, {
        action,
        note: budDecisionNote.trim() || undefined,
      });
      setNotice(`Budget status is now ${res.budget_status}.`);
      setBudDecisionNote("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: supKind,
        idempotency_key: generateIdempotencyKey("sup"),
      };
      if (supNote.trim()) body.note = supNote.trim();
      if (supKind === "facilities") {
        body.category = supCategory;
        if (supLocId.trim() && isUuid(supLocId)) body.location_id = supLocId.trim();
      }
      const res = await eventsApi.coordination.requestSupport(eventId, body);
      setNotice(
        res.status === "delivered"
          ? `${supKind} support request delivered (${res.delivered_ref ?? "confirmed"}).`
          : `${supKind} support request saved as NOT DELIVERED: ${res.detail ?? "target module unavailable"}.`,
      );
      setSupNote("");
      setSupLocId("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleInviteGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await eventsApi.coordination.inviteGuest(eventId, {
        idempotency_key: generateIdempotencyKey("gst"),
        full_name: guestName.trim(),
        phone: guestPhone.trim(),
        ...(guestOrg.trim() ? { organisation: guestOrg.trim() } : {}),
        ...(guestPurpose.trim() ? { purpose: guestPurpose.trim() } : {}),
      });
      setNotice(
        res.reception_status === "created"
          ? `Guest added and M21 Reception appointment created.`
          : `Guest added to list only (M21 Reception NOT DELIVERED: ${res.reception_detail ?? "reception module unavailable"}).`,
      );
      setGuestName("");
      setGuestPhone("");
      setGuestOrg("");
      setGuestPurpose("");
      await loadForEvent(eventId);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <Compass size={13} aria-hidden />
              M23 Facilities · M16 Library · M22 Medical · M21 Reception
            </span>
            <h1 className="ev-hero-title ev-display">Operational Coordination</h1>
            <p className="ev-hero-subtitle">
              Book M23 rooms and M16 library resources with clash protection, govern event budgets, request M23/M22
              support, and register M21 guests with transparent delivered vs. not-delivered status.
            </p>
          </div>
        </div>
      </section>

      <div className="ev-card" style={{ padding: "0.95rem 1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.65rem" }}>
          <label className="ev-label" htmlFor="coord-ev-sel">
            Active Event:
          </label>
          <select id="coord-ev-sel" className="ev-select" style={{ maxWidth: "440px" }} value={eventId} onChange={(e) => handleSelectEvent(e.target.value)}>
            <option value="">Select an event…</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({formatEvDate(ev.starts_on)}) — {ev.status.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" disabled={!eventId} onClick={() => void loadForEvent(eventId)}>
            <RefreshCw size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="ev-tabs" role="tablist" aria-label="Coordination panels">
        <button type="button" className="ev-tab" data-active={tab === "resources"} onClick={() => setTab("resources")}>
          <Building2 size={15} aria-hidden />
          Rooms &amp; Resources ({resources.length})
        </button>
        <button type="button" className="ev-tab" data-active={tab === "budget"} onClick={() => setTab("budget")}>
          <IndianRupee size={15} aria-hidden />
          Event Budget ({budget?.budget_status ?? "none"})
        </button>
        <button type="button" className="ev-tab" data-active={tab === "support"} onClick={() => setTab("support")}>
          <ShieldAlert size={15} aria-hidden />
          Support &amp; Guests ({support.length + guests.length})
        </button>
      </div>

      {notice ? <EvBanner tone={notice.includes("NOT DELIVERED") ? "warn" : "success"}>{notice}</EvBanner> : null}
      <EvErrorNotice error={error} onRetry={() => void loadForEvent(eventId)} />

      {tab === "resources" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">Booked &amp; Requested Resources</h2>
                <p className="ev-card-desc">
                  Confirming an M23 room enforces exclusive slot locking and rejects unsafe/closed/downtime rooms.
                </p>
              </div>
            </div>
            <input
              className="ev-input"
              placeholder="Decision note (mandatory min 3 chars when rejecting)"
              value={resDecisionNote}
              onChange={(e) => setResDecisionNote(e.target.value)}
            />
            {loading ? (
              <div className="ev-skeleton" style={{ height: 150 }} />
            ) : resources.length === 0 ? (
              <EvEmptyState title="No resources requested" description="Request a campus room (M23), library item (M16), or equipment." />
            ) : (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Resource</th>
                      <th>Qty</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resources.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{r.label}</div>
                          <div style={{ fontSize: "0.74rem", color: "var(--ev-muted)" }}>
                            {r.kind.replace(/_/g, " ")} · v{r.version}
                            {r.facility_location_id ? " · M23 Room" : ""}
                            {r.library_book_id ? " · M16 Library" : ""}
                          </div>
                        </td>
                        <td className="ev-tabular">{r.quantity}</td>
                        <td>
                          <EvBadge tone={statusTone(r.status)}>{r.status.replace(/_/g, " ")}</EvBadge>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                            {r.status === "requested" || r.status === "needs_review" ? (
                              <>
                                <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleResourceDecision(r.id, "confirm")}>
                                  <Check size={13} aria-hidden />
                                  Confirm
                                </button>
                                <button type="button" className="ev-btn ev-btn-danger ev-btn-sm" disabled={submitting} onClick={() => void handleResourceDecision(r.id, "reject")}>
                                  <X size={13} aria-hidden />
                                </button>
                              </>
                            ) : null}
                            {r.status === "confirmed" ? (
                              <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" disabled={submitting} onClick={() => void handleResourceDecision(r.id, "release")}>
                                Release
                              </button>
                            ) : null}
                          </div>
                        </td>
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
                <h2 className="ev-card-title ev-display">
                  <Plus size={16} aria-hidden />
                  Add Resource / Room Request
                </h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleSaveResource(e)} className="ev-form-grid">
              <div className="ev-field">
                <label className="ev-label" htmlFor="res-kind">
                  Resource Kind
                </label>
                <select id="res-kind" className="ev-select" value={resKind} onChange={(e) => setResKind(e.target.value as ResourceKind)}>
                  {RESOURCE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="res-qty">
                  Quantity
                </label>
                <input id="res-qty" type="number" min={1} className="ev-input" value={resQty} onChange={(e) => setResQty(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="res-lbl">
                  Label *
                </label>
                <input id="res-lbl" className="ev-input" required placeholder="Main Auditorium / Wireless Microphones" value={resLabel} onChange={(e) => setResLabel(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="res-fac">
                  M23 Facility Location UUID (for rooms)
                </label>
                <input id="res-fac" className="ev-input" placeholder="M23 Location UUID" value={resFacLocId} onChange={(e) => setResFacLocId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="res-lib">
                  M16 Library Book UUID (for library)
                </label>
                <input id="res-lib" className="ev-input" placeholder="M16 Book UUID" value={resLibBookId} onChange={(e) => setResLibBookId(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="res-note">
                  Setup Note
                </label>
                <input id="res-note" className="ev-input" placeholder="Seating arrangement or AV instructions" value={resNote} onChange={(e) => setResNote(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting || !eventId}>
                  Add Resource Request
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === "budget" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">Event Budget &amp; Variance</h2>
                <p className="ev-card-desc">
                  Planned: {formatPaiseInr(budget?.planned_paise)} · Actual: {formatPaiseInr(budget?.actual_paise)} ·
                  Fee Income: {formatPaiseInr(budget?.fee_income_paise)}
                </p>
              </div>
              <EvBadge tone={statusTone(budget?.budget_status)}>{budget?.budget_status ?? "none"}</EvBadge>
            </div>

            {budget && budget.lines.length > 0 ? (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Planned</th>
                      <th>Actual</th>
                      <th>Variance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {budget.lines.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{l.category}</div>
                          {l.description ? <div style={{ fontSize: "0.75rem", color: "var(--ev-muted)" }}>{l.description}</div> : null}
                        </td>
                        <td className="ev-tabular">{formatPaiseInr(l.planned_paise)}</td>
                        <td className="ev-tabular">{l.actual_paise != null ? formatPaiseInr(l.actual_paise) : "—"}</td>
                        <td className="ev-tabular" style={{ color: (l.variance_paise ?? 0) > 0 ? "var(--ev-coral)" : "var(--ev-teal)" }}>
                          {l.variance_paise != null ? formatPaiseInr(l.variance_paise) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EvEmptyState title="No budget lines yet" description="Add planned expense lines and submit for principal approval." />
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.75rem" }}>
              <input
                className="ev-input"
                placeholder="Approval / rejection note (min 5 chars when rejecting)"
                value={budDecisionNote}
                onChange={(e) => setBudDecisionNote(e.target.value)}
              />
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                {budget && ["draft", "rejected"].includes(budget.budget_status) ? (
                  <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleBudgetDecision("submit")}>
                    Submit Budget
                  </button>
                ) : null}
                {budget?.budget_status === "submitted" ? (
                  <>
                    <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleBudgetDecision("approve")}>
                      Approve Budget
                    </button>
                    <button type="button" className="ev-btn ev-btn-danger ev-btn-sm" disabled={submitting} onClick={() => void handleBudgetDecision("reject")}>
                      Reject Budget
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <section className="ev-card">
              <div className="ev-card-header">
                <div>
                  <h2 className="ev-card-title ev-display">Add Planned Budget Line</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleSaveBudgetLine(e)} className="ev-form-grid">
                <div className="ev-field">
                  <label className="ev-label" htmlFor="bl-cat">
                    Category
                  </label>
                  <select id="bl-cat" className="ev-select" value={budCat} onChange={(e) => setBudCat(e.target.value as BudgetCategory)}>
                    {BUDGET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="bl-amt">
                    Planned Amount (₹) *
                  </label>
                  <input id="bl-amt" type="number" min={0} step="0.01" className="ev-input" required value={budPlannedRs} onChange={(e) => setBudPlannedRs(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <label className="ev-label" htmlFor="bl-desc">
                    Description
                  </label>
                  <input id="bl-desc" className="ev-input" placeholder="Stage sound & lighting hire" value={budDesc} onChange={(e) => setBudDesc(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting || !eventId}>
                    Save Planned Line
                  </button>
                </div>
              </form>
            </section>

            {budget?.budget_status === "approved" ? (
              <section className="ev-card">
                <div className="ev-card-header">
                  <div>
                    <h2 className="ev-card-title ev-display">Record Actual Spend</h2>
                    <p className="ev-card-desc">Enabled only after principal budget approval.</p>
                  </div>
                </div>
                <form onSubmit={(e) => void handleRecordActual(e)} className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-label" htmlFor="act-line">
                      Budget Line *
                    </label>
                    <select id="act-line" className="ev-select" required value={actualLineId} onChange={(e) => setActualLineId(e.target.value)}>
                      <option value="">Select line…</option>
                      {budget.lines.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.category} ({formatPaiseInr(l.planned_paise)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="ev-field">
                    <label className="ev-label" htmlFor="act-amt">
                      Actual Amount (₹) *
                    </label>
                    <input id="act-amt" type="number" min={0} step="0.01" className="ev-input" required value={actualRs} onChange={(e) => setActualRs(e.target.value)} />
                  </div>
                  <div className="ev-field ev-field-full">
                    <button type="submit" className="ev-btn ev-btn-secondary" disabled={submitting}>
                      Save Actual Spend
                    </button>
                  </div>
                </form>
              </section>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === "support" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">M23 Facilities &amp; M22 Medical Support</h2>
                <p className="ev-card-desc">Honest delivery status: never shown as delivered if a target module is absent.</p>
              </div>
            </div>
            {support.length > 0 ? (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Status</th>
                      <th>Reference / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {support.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: 700, color: "var(--ev-navy)" }}>
                          {s.kind === "facilities" ? "M23 Facilities" : "M22 Medical"}
                          <div style={{ fontSize: "0.73rem", color: "var(--ev-muted)" }}>{formatEvDateTime(s.created_at)}</div>
                        </td>
                        <td>
                          <EvBadge tone={statusTone(s.status)}>
                            {s.status === "delivered" ? "delivered" : "not delivered"}
                          </EvBadge>
                        </td>
                        <td style={{ fontSize: "0.81rem" }}>{s.delivered_ref || s.detail || s.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EvEmptyState title="No support requests" description="Request facilities setup (M23) or medical cover (M22) for this event." />
            )}

            <form onSubmit={(e) => void handleRequestSupport(e)} className="ev-form-grid" style={{ borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.85rem" }}>
              <div className="ev-field">
                <label className="ev-label" htmlFor="sup-kind">
                  Support Type
                </label>
                <select id="sup-kind" className="ev-select" value={supKind} onChange={(e) => setSupKind(e.target.value as "facilities" | "medical")}>
                  <option value="facilities">M23 Facilities Setup</option>
                  <option value="medical">M22 Medical Cover</option>
                </select>
              </div>
              {supKind === "facilities" ? (
                <>
                  <div className="ev-field">
                    <label className="ev-label" htmlFor="sup-cat">
                      Facilities Category
                    </label>
                    <select id="sup-cat" className="ev-select" value={supCategory} onChange={(e) => setSupCategory(e.target.value)}>
                      <option value="other">Other</option>
                      <option value="electrical">Electrical</option>
                      <option value="it_av">IT / AV</option>
                      <option value="furniture">Furniture</option>
                      <option value="cleaning">Cleaning</option>
                      <option value="safety">Safety</option>
                    </select>
                  </div>
                  <div className="ev-field ev-field-full">
                    <label className="ev-label" htmlFor="sup-loc">
                      M23 Location UUID (optional if room already booked)
                    </label>
                    <input id="sup-loc" className="ev-input" value={supLocId} onChange={(e) => setSupLocId(e.target.value)} />
                  </div>
                </>
              ) : null}
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="sup-note">
                  Coordination Note
                </label>
                <input id="sup-note" className="ev-input" placeholder="First-aid station near sports track / PA setup" value={supNote} onChange={(e) => setSupNote(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting || !eventId}>
                  Request Support
                </button>
              </div>
            </form>
          </section>

          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">
                  <UserPlus size={16} aria-hidden />
                  Guest List &amp; M21 Reception
                </h2>
                <p className="ev-card-desc">Shows clearly whether an M21 visitor appointment was created or not delivered.</p>
              </div>
            </div>
            {guests.length > 0 ? (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Guest</th>
                      <th>M21 Reception</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {guests.map((g) => (
                      <tr key={g.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{g.full_name}</div>
                          {g.organisation ? <div style={{ fontSize: "0.75rem", color: "var(--ev-muted)" }}>{g.organisation}</div> : null}
                        </td>
                        <td>
                          <EvBadge tone={statusTone(g.reception_status)}>
                            {g.reception_status === "created" ? "appointment created" : "not delivered"}
                          </EvBadge>
                        </td>
                        <td style={{ fontSize: "0.8rem", color: "var(--ev-muted)" }}>{g.reception_detail || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EvEmptyState title="No guests invited" description="Invite chief guests or external judges and coordinate gate entry via M21." />
            )}

            <form onSubmit={(e) => void handleInviteGuest(e)} className="ev-form-grid" style={{ borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.85rem" }}>
              <div className="ev-field">
                <label className="ev-label" htmlFor="gst-name">
                  Full Name *
                </label>
                <input id="gst-name" className="ev-input" required placeholder="Dr. Meera Nair" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="gst-phone">
                  Phone *
                </label>
                <input id="gst-phone" className="ev-input" required placeholder="+91 9876543210" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="gst-org">
                  Organisation
                </label>
                <input id="gst-org" className="ev-input" placeholder="IIT Kanpur" value={guestOrg} onChange={(e) => setGuestOrg(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="gst-purp">
                  Purpose
                </label>
                <input id="gst-purp" className="ev-input" placeholder="Chief Guest / Keynote" value={guestPurpose} onChange={(e) => setGuestPurpose(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting || !eventId}>
                  Add Guest &amp; Notify M21
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
