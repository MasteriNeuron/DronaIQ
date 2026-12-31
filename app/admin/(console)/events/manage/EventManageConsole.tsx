"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import { CampusSelect } from "@/components/admin/CampusSelect";
import { SessionSelect } from "@/components/admin/SessionSelect";
import { Check, History, Plus, RefreshCw, Save, SlidersHorizontal, X } from "lucide-react";
import {
  EVENT_CATEGORIES,
  EVENT_TYPES,
  REMINDER_DAY_OPTIONS,
  eventsApi,
  formatPaiseInr,
  isUuid,
  rupeesToPaise,
  type EventCalendarType,
  type EventCategory,
  type EventType,
  type EventVisibility,
  type SchoolEvent,
} from "../_lib/api";
import {
  EvBadge,
  EvBanner,
  EvEmptyState,
  EvErrorNotice,
  categoryTone,
  formatEvDate,
  formatEvDateTime,
  statusTone,
} from "../_components/EventsUI";

/** Today as YYYY-MM-DD in the browser's own time zone (the database compares end dates with the school's current date). */
function localYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function EventManageConsole() {
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [selected, setSelected] = useState<SchoolEvent | null>(null);
  const [historyRows, setHistoryRows] = useState<Array<Record<string, unknown>>>([]);
  const [approvalRows, setApprovalRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rescheduleBanner, setRescheduleBanner] = useState(false);

  // Create form
  const [sessionId, setSessionId] = useState("");
  const [campusId, setCampusId] = useState("");
  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState<EventType>("annual_function");
  const [calendarType, setCalendarType] = useState<EventCalendarType>("cultural");
  const [category, setCategory] = useState<EventCategory>("cultural");
  const [visibility, setVisibility] = useState<EventVisibility>("school");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [startsAt, setStartsAt] = useState("09:00");
  const [endsAt, setEndsAt] = useState("13:00");
  const [venue, setVenue] = useState("");
  const [organizerId, setOrganizerId] = useState("");
  const [coordinatorId, setCoordinatorId] = useState("");
  const [maxParticipants, setMaxParticipants] = useState("");
  const [waitlistEnabled, setWaitlistEnabled] = useState(true);
  const [feeRs, setFeeRs] = useState("0");
  const [requiresConsent, setRequiresConsent] = useState(true);
  const [reminderDays, setReminderDays] = useState<number[]>([1]);
  const [description, setDescription] = useState("");

  // Edit / Lifecycle / Approval state for selected event
  const [editTitle, setEditTitle] = useState("");
  const [editVenue, setEditVenue] = useState("");
  const [editStartsOn, setEditStartsOn] = useState("");
  const [editEndsOn, setEditEndsOn] = useState("");
  const [editMaxPart, setEditMaxPart] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [approvalComment, setApprovalComment] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await eventsApi.events.list();
      setEvents(res.items ?? []);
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
        if (active) setEvents(res.items ?? []);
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

  const inspectEvent = async (id: string) => {
    setError(null);
    setRescheduleBanner(false);
    try {
      const [detail, hist] = await Promise.all([
        eventsApi.events.get(id),
        eventsApi.events.history(id).catch(() => ({ history: [], approvals: [] })),
      ]);
      setSelected(detail);
      setEditTitle(detail.title);
      setEditVenue(detail.venue ?? "");
      setEditStartsOn(detail.starts_on);
      setEditEndsOn(detail.ends_on);
      setEditMaxPart(detail.max_participants ? String(detail.max_participants) : "");
      setEditDesc(detail.description ?? "");
      setHistoryRows(hist.history ?? []);
      setApprovalRows(hist.approvals ?? []);
    } catch (err) {
      setError(err);
    }
  };

  const toggleReminderDay = (day: number) => {
    setReminderDays((prev) => {
      if (prev.includes(day)) return prev.filter((d) => d !== day);
      if (prev.length >= 5) return prev;
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(sessionId)) {
      setError(new Error("Choose an academic session to create an event."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        academic_session_id: sessionId.trim(),
        title: title.trim(),
        event_type: eventType,
        calendar_type: calendarType,
        category,
        visibility,
        starts_on: startsOn,
        ends_on: endsOn || startsOn,
        waitlist_enabled: waitlistEnabled,
        fee_amount_paise: rupeesToPaise(feeRs),
        requires_guardian_consent: requiresConsent,
        reminder_days: reminderDays,
      };
      if (campusId.trim() && isUuid(campusId)) body.campus_id = campusId.trim();
      if (startsAt.trim()) body.starts_at = startsAt.trim();
      if (endsAt.trim()) body.ends_at = endsAt.trim();
      if (venue.trim()) body.venue = venue.trim();
      if (organizerId.trim() && isUuid(organizerId)) body.organizer_staff_id = organizerId.trim();
      if (coordinatorId.trim() && isUuid(coordinatorId)) body.coordinator_staff_id = coordinatorId.trim();
      if (maxParticipants.trim()) body.max_participants = Number(maxParticipants);
      if (description.trim()) body.description = description.trim();

      const created = await eventsApi.events.create(body);
      setNotice(`Event "${created.title}" created (${created.approval_status}).`);
      setTitle("");
      setVenue("");
      setDescription("");
      await loadEvents();
      await inspectEvent(created.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setRescheduleBanner(false);
    try {
      const patch: Record<string, unknown> = {
        title: editTitle.trim(),
        venue: editVenue.trim() || null,
        starts_on: editStartsOn,
        ends_on: editEndsOn,
        description: editDesc.trim() || null,
        expected_version: selected.schedule_version ?? selected.version ?? 1,
      };
      if (editMaxPart.trim()) patch.max_participants = Number(editMaxPart);

      const updated = await eventsApi.events.update(selected.id, patch);
      if (updated.approval_status === "pending" && selected.approval_status === "approved") {
        setRescheduleBanner(true);
      }
      setNotice(`Event "${updated.title}" saved (approval: ${updated.approval_status}).`);
      await loadEvents();
      await inspectEvent(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproval = async (decision: "approved" | "rejected") => {
    if (!selected) return;
    if (decision === "rejected" && !approvalComment.trim()) {
      setError(new Error("A rejection comment is required when rejecting an event."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.events.decideApproval(selected.id, {
        decision,
        comments: approvalComment.trim() || undefined,
      });
      setNotice(`Event ${decision}.`);
      setApprovalComment("");
      await loadEvents();
      await inspectEvent(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatus = async (nextStatus: "registration_open" | "completed") => {
    if (!selected) return;
    if (nextStatus === "completed" && selected.ends_on > localYmd()) {
      setError(new Error(`An event can be marked completed only on or after its end date (${selected.ends_on}).`));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.events.setStatus(selected.id, nextStatus);
      setNotice(`Event status changed to ${nextStatus.replace(/_/g, " ")}.`);
      await loadEvents();
      await inspectEvent(selected.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || cancelReason.trim().length < 3) {
      setError(new Error("Enter a cancellation reason (at least 3 characters)."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.events.cancel(selected.id, cancelReason.trim());
      setNotice("Event cancelled. Registrations were cancelled and booked resources released.");
      setCancelReason("");
      await loadEvents();
      await inspectEvent(selected.id);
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
              <SlidersHorizontal size={13} aria-hidden />
              Lifecycle, Governance &amp; Schedule Versioning
            </span>
            <h1 className="ev-hero-title ev-display">Event Manager</h1>
            <p className="ev-hero-subtitle">
              Create and edit events with optimistic version locking, principal approval workflows, registration
              publication, and transparent schedule-change governance.
            </p>
          </div>
        </div>
      </section>

      {notice ? <EvBanner tone="success">{notice}</EvBanner> : null}
      {rescheduleBanner ? (
        <EvBanner tone="warn" title="Schedule changed — awaiting principal approval">
          Significant schedule, venue, capacity, or title edits sent this event back to pending approval. Registration
          is paused and will resume once re-approved; existing registrants are preserved, confirmed resources now need
          re-confirmation, and an M18 rescheduled notice (activities.event.rescheduled) has been queued.
        </EvBanner>
      ) : null}
      <EvErrorNotice error={error} onRetry={() => void loadEvents()} />

      <div className="ev-grid-2">
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">All Visible Events ({events.length})</h2>
              <p className="ev-card-desc">Select an event to edit, approve, open registration, complete, or cancel.</p>
            </div>
            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadEvents()}>
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>
          {loading ? (
            <div className="ev-skeleton ev-u-53" />
          ) : events.length === 0 ? (
            <EvEmptyState title="No events created yet" description="Use the form on the right to schedule a new event." />
          ) : (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Dates</th>
                    <th>Approval</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr
                      key={ev.id}
                      className={selected?.id === ev.id ? "cursor-pointer bg-[rgba(210,166,74,0.08)]" : "cursor-pointer"}
                      onClick={() => void inspectEvent(ev.id)}
                    >
                      <td>
                        <div className="ev-u-3">{ev.title}</div>
                        <div className="ev-u-35">
                          <EvBadge tone={categoryTone(ev.category)}>{ev.category.replace(/_/g, " ")}</EvBadge>{" "}
                          {ev.venue ? `· ${ev.venue}` : ""}
                        </div>
                      </td>
                      <td className="ev-tabular ev-u-22">
                        {formatEvDate(ev.starts_on)}
                      </td>
                      <td>
                        <EvBadge tone={statusTone(ev.approval_status)}>{ev.approval_status}</EvBadge>
                      </td>
                      <td>
                        <EvBadge tone={statusTone(ev.status)}>{ev.status.replace(/_/g, " ")}</EvBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="ev-u-8">
          {selected ? (
            <section className="ev-card">
              <div className="ev-card-header">
                <div>
                  <h2 className="ev-card-title ev-display">{selected.title}</h2>
                  <p className="ev-card-desc">
                    v{selected.schedule_version ?? selected.version ?? 1} · Access: {selected.access ?? "staff"} ·
                    Registered: {selected.registered ?? 0} · Waitlisted: {selected.waitlisted ?? 0} · Fee:{" "}
                    {formatPaiseInr(selected.fee_amount_paise)}
                  </p>
                </div>
                <EvBadge tone={statusTone(selected.status)}>{selected.status.replace(/_/g, " ")}</EvBadge>
              </div>

              {selected.approval_status === "pending" && selected.status !== "cancelled" ? (
                <div className="ev-u-54">
                  <div className="ev-label">Principal Approval Decision</div>
                  <input
                    className="ev-input"
                    placeholder="Approval note (mandatory when rejecting)"
                    value={approvalComment}
                    onChange={(e) => setApprovalComment(e.target.value)}
                  />
                  <div className="ev-u-55">
                    <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleApproval("approved")}>
                      <Check size={14} aria-hidden />
                      Approve Event
                    </button>
                    <button type="button" className="ev-btn ev-btn-danger ev-btn-sm" disabled={submitting} onClick={() => void handleApproval("rejected")}>
                      <X size={14} aria-hidden />
                      Reject Event
                    </button>
                  </div>
                </div>
              ) : null}

              {selected.access === "manage" && selected.status !== "cancelled" ? (
                <>
                  <div className="ev-u-56">
                    {selected.approval_status === "approved" && selected.status === "planned" ? (
                      <button type="button" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting} onClick={() => void handleStatus("registration_open")}>
                        Open Registration
                      </button>
                    ) : null}
                    {selected.status !== "completed" && selected.approval_status === "approved" ? (
                      <button
                        type="button"
                        className="ev-btn ev-btn-secondary ev-btn-sm"
                        disabled={submitting || selected.ends_on > localYmd()}
                        title={selected.ends_on > localYmd() ? `Available from ${selected.ends_on}, the event's end date` : undefined}
                        onClick={() => void handleStatus("completed")}
                      >
                        Mark Completed
                      </button>
                    ) : null}
                  </div>

                  <form onSubmit={(e) => void handlePatch(e)} className="ev-form-grid">
                    <div className="ev-field ev-field-full">
                      <label className="ev-label" htmlFor="ed-title">
                        Edit Title (version-checked)
                      </label>
                      <input id="ed-title" className="ev-input" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </div>
                    <div className="ev-field">
                      <label className="ev-label" htmlFor="ed-start">
                        Starts On
                      </label>
                      <input id="ed-start" type="date" className="ev-input" required value={editStartsOn} onChange={(e) => setEditStartsOn(e.target.value)} />
                    </div>
                    <div className="ev-field">
                      <label className="ev-label" htmlFor="ed-end">
                        Ends On
                      </label>
                      <input id="ed-end" type="date" className="ev-input" required value={editEndsOn} onChange={(e) => setEditEndsOn(e.target.value)} />
                    </div>
                    <div className="ev-field">
                      <label className="ev-label" htmlFor="ed-venue">
                        Venue
                      </label>
                      <input id="ed-venue" className="ev-input" value={editVenue} onChange={(e) => setEditVenue(e.target.value)} />
                    </div>
                    <div className="ev-field">
                      <label className="ev-label" htmlFor="ed-cap">
                        Max Participants
                      </label>
                      <input id="ed-cap" type="number" min={1} className="ev-input" value={editMaxPart} onChange={(e) => setEditMaxPart(e.target.value)} />
                    </div>
                    <div className="ev-field ev-field-full">
                      <label className="ev-label" htmlFor="ed-desc">
                        Description
                      </label>
                      <textarea id="ed-desc" className="ev-textarea" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                    </div>
                    <div className="ev-field ev-field-full">
                      <button type="submit" className="ev-btn ev-btn-primary ev-btn-sm" disabled={submitting}>
                        <Save size={14} aria-hidden />
                        Save Changes (v{selected.schedule_version ?? selected.version ?? 1})
                      </button>
                    </div>
                  </form>

                  <form onSubmit={(e) => void handleCancel(e)} className="ev-u-57">
                    <input
                      className="ev-input"
                      placeholder="Cancellation reason (min 3 chars)…"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <button type="submit" className="ev-btn ev-btn-danger ev-btn-sm" disabled={submitting}>
                      Cancel Event
                    </button>
                  </form>
                </>
              ) : null}

              {historyRows.length > 0 || approvalRows.length > 0 ? (
                <div className="ev-u-58">
                  <div className="ev-label ev-u-59">
                    <History size={14} aria-hidden />
                    Recent History &amp; Approvals ({historyRows.length + approvalRows.length})
                  </div>
                  {historyRows.slice(0, 5).map((h, i) => (
                    <div key={`h-${i}`} className="ev-u-60">
                      <span className="ev-u-61">{String(h.action ?? "event")}</span>
                      <span>{formatEvDateTime(String(h.created_at ?? ""))}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">
                  <Plus size={16} aria-hidden />
                  Create New Event
                </h2>
                <p className="ev-card-desc">Campus-scoped administrators must choose their campus.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="ev-form-grid">
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="cr-title">
                  Event Title *
                </label>
                <input id="cr-title" className="ev-input" required placeholder="Annual Science & Robotics Exhibition" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-session">
                  Academic Session *
                </label>
                <SessionSelect id="cr-session" className="ev-input" required preselectActive value={sessionId} onChange={setSessionId} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-campus">
                  Campus (optional for school-wide)
                </label>
                <CampusSelect id="cr-campus" className="ev-input" emptyLabel="School-wide" value={campusId} onChange={setCampusId} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-type">
                  Event Type
                </label>
                <select id="cr-type" className="ev-select" value={eventType} onChange={(e) => setEventType(e.target.value as EventType)}>
                  {EVENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-cat">
                  Category
                </label>
                <select id="cr-cat" className="ev-select" value={category} onChange={(e) => setCategory(e.target.value as EventCategory)}>
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-cal">
                  Calendar
                </label>
                <select id="cr-cal" className="ev-select" value={calendarType} onChange={(e) => setCalendarType(e.target.value as EventCalendarType)}>
                  <option value="cultural">Cultural</option>
                  <option value="academic">Academic</option>
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-vis">
                  Visibility
                </label>
                <select id="cr-vis" className="ev-select" value={visibility} onChange={(e) => setVisibility(e.target.value as EventVisibility)}>
                  <option value="school">School-wide</option>
                  <option value="eligible">Eligible classes/students only</option>
                  <option value="staff">Staff only</option>
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-start">
                  Starts On *
                </label>
                <input id="cr-start" type="date" className="ev-input" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-end">
                  Ends On *
                </label>
                <input id="cr-end" type="date" className="ev-input" required value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-stime">
                  Start Time (IST)
                </label>
                <input id="cr-stime" type="time" className="ev-input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-etime">
                  End Time (IST)
                </label>
                <input id="cr-etime" type="time" className="ev-input" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-venue">
                  Venue
                </label>
                <input id="cr-venue" className="ev-input" placeholder="Main Auditorium" value={venue} onChange={(e) => setVenue(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-cap">
                  Max Participants
                </label>
                <input id="cr-cap" type="number" min={1} className="ev-input" placeholder="Leave blank for unlimited" value={maxParticipants} onChange={(e) => setMaxParticipants(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-fee">
                  Fee Amount (₹)
                </label>
                <input id="cr-fee" type="number" min={0} step="0.01" className="ev-input" value={feeRs} onChange={(e) => setFeeRs(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-org">
                  Organizer Staff member
                </label>
                <PersonSelect kind="staff" id="cr-org" className="ev-input" value={organizerId} placeholder="Optional staff" onChange={setOrganizerId} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cr-coord">
                  Coordinator Staff member
                </label>
                <PersonSelect kind="staff" id="cr-coord" className="ev-input" value={coordinatorId} placeholder="Optional staff" onChange={setCoordinatorId} />
              </div>
              <div className="ev-field ev-field-full">
                <span className="ev-label">Reminder Days Before Event (max 5)</span>
                <div className="ev-u-62">
                  {REMINDER_DAY_OPTIONS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`ev-btn ev-btn-sm ${reminderDays.includes(d) ? "ev-btn-primary" : "ev-btn-secondary"}`}
                      onClick={() => toggleReminderDay(d)}
                    >
                      {d === 0 ? "Same day" : `${d}d before`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ev-field ev-field-full ev-u-63">
                <label className="ev-checkbox-row">
                  <input type="checkbox" checked={waitlistEnabled} onChange={(e) => setWaitlistEnabled(e.target.checked)} />
                  Enable waitlist when full
                </label>
                <label className="ev-checkbox-row">
                  <input type="checkbox" checked={requiresConsent} onChange={(e) => setRequiresConsent(e.target.checked)} />
                  Require guardian consent
                </label>
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="cr-desc">
                  Description
                </label>
                <textarea id="cr-desc" className="ev-textarea" placeholder="Schedule highlights, dress code, or guidelines…" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting}>
                  Create Event
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
