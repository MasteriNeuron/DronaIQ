"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type AlumniEvent,
  type EventRsvp,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

export default function EventsConsole() {
  const [events, setEvents] = useState<AlumniEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [mode, setMode] = useState<"create" | "proposal">("create");
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [venue, setVenue] = useState("");
  const [capacity, setCapacity] = useState("100");
  const [m24EventId, setM24EventId] = useState("");
  const [description, setDescription] = useState("");

  const [selectedEvent, setSelectedEvent] = useState<AlumniEvent | null>(null);
  const [rsvps, setRsvps] = useState<EventRsvp[]>([]);
  const [rsvpsLoading, setRsvpsLoading] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listEvents();
      setEvents(extractList<AlumniEvent>(res, ["events", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEvents();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadEvents]);

  async function handleSubmitEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startsAt) return;
    setError(null);
    setSuccess(null);
    const payload = {
      title: title.trim(),
      starts_at: new Date(startsAt).toISOString(),
      venue: venue.trim() || undefined,
      capacity: capacity ? Number(capacity) : undefined,
      m24_event_id: m24EventId.trim() || undefined,
      description: description.trim() || undefined,
    };
    try {
      if (mode === "create") {
        await alumniApi.createEvent(payload);
        setSuccess("Alumni reunion/event created.");
      } else {
        await alumniApi.proposeEvent(payload);
        setSuccess("Alumni event proposal submitted for staff approval.");
      }
      setTitle("");
      setStartsAt("");
      setVenue("");
      setM24EventId("");
      setDescription("");
      await loadEvents();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleProposalDecision(id: string, decision: "approve" | "decline") {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideEventProposal(id, { decision });
      setSuccess(`Proposal ${decision === "approve" ? "approved" : "declined"}.`);
      await loadEvents();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleStatusChange(id: string, status: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.changeEventStatus(id, { status });
      setSuccess(`Event status updated to ${status}.`);
      await loadEvents();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRsvp(id: string) {
    setError(null);
    setSuccess(null);
    try {
      const res = await alumniApi.rsvpEvent(id, { guest_count: 1 });
      const st = res?.status ?? "going";
      setSuccess(`RSVP recorded with authoritative status: ${st.toUpperCase()}.`);
      await loadEvents();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleCancelRsvp(id: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.cancelEventRsvp(id);
      setSuccess("RSVP cancelled.");
      await loadEvents();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openRsvpRoster(ev: AlumniEvent) {
    setSelectedEvent(ev);
    setRsvpsLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listEventRsvps(ev.id);
      setRsvps(extractList<EventRsvp>(res, ["rsvps", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setRsvpsLoading(false);
    }
  }

  async function handleAttendance(profileId: string, attended: boolean) {
    if (!selectedEvent) return;
    setError(null);
    try {
      await alumniApi.markEventAttendance(selectedEvent.id, { profile_id: profileId, attended });
      setSuccess(`Attendance updated (${attended ? "Present" : "Absent"}).`);
      await openRsvpRoster(selectedEvent);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Reunions & Alumni Gatherings"
        title="Reunions & Alumni Events"
        subtitle="Manage reunions, alumni event proposals, capacity-enforced RSVPs (going vs waitlist), and check-in attendance."
      />

      <BoundaryDisclosure
        title="M24 vs M33 Ownership Boundary"
        text="M24 Events & Activities registration is student-only. M33 exclusively owns alumni RSVPs, waitlists, and attendance rosters. You may optionally attach a soft m24_event_id reference to coordinate campus scheduling."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel
          title={mode === "create" ? "Create Alumni Event" : "Submit Alumni Event Proposal"}
          subtitle="Optional soft link to an M24 campus calendar event."
          actions={
            <div className="flex gap-1">
              <button
                type="button"
                className={`alu-btn alu-btn-sm ${mode === "create" ? "alu-btn-primary" : "alu-btn-secondary"}`}
                onClick={() => setMode("create")}
              >
                Staff Create
              </button>
              <button
                type="button"
                className={`alu-btn alu-btn-sm ${mode === "proposal" ? "alu-btn-gold" : "alu-btn-secondary"}`}
                onClick={() => setMode("proposal")}
              >
                Propose
              </button>
            </div>
          }
        >
          <form className="space-y-3" onSubmit={(e) => void handleSubmitEvent(e)}>
            <div>
              <label className="alu-label" htmlFor="ev-title">Event Title *</label>
              <input id="ev-title" className="alu-input" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <label className="alu-label" htmlFor="ev-starts">Start Date & Time *</label>
              <input id="ev-starts" className="alu-input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="ev-venue">Venue</label>
                <input id="ev-venue" className="alu-input" value={venue} onChange={(e) => setVenue(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="ev-cap">Capacity</label>
                <input id="ev-cap" className="alu-input" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="ev-m24">Optional Soft M24 Event ID</label>
              <input id="ev-m24" className="alu-input" value={m24EventId} onChange={(e) => setM24EventId(e.target.value)} placeholder="Optional M24 reference UUID" />
            </div>
            <div>
              <label className="alu-label" htmlFor="ev-desc">Description</label>
              <textarea id="ev-desc" className="alu-textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              {mode === "create" ? "Create Reunion / Event" : "Submit Proposal"}
            </button>
          </form>
        </Panel>

        <Panel title="Reunions & Events Schedule" subtitle="Authoritative going vs waitlist RSVP states." className="lg:col-span-2">
          {loading ? (
            <LoadingBlock label="Loading alumni events..." />
          ) : events.length === 0 ? (
            <EmptyState title="No alumni events yet" description="Create a reunion or submit an alumni event proposal." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Schedule & Venue</th>
                    <th>Status</th>
                    <th>Going / Waitlist</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td>
                        <div className="font-semibold text-[#10243D]">{ev.title}</div>
                        {ev.m24_event_id ? (
                          <div className="text-[11px] text-[#8a6416]">Soft-linked M24 ref</div>
                        ) : null}
                      </td>
                      <td className="text-xs text-[#52647C]">
                        <div>{ev.starts_at ? new Date(ev.starts_at).toLocaleString("en-IN") : "TBD"}</div>
                        <div>{ev.venue ?? "Campus"}</div>
                      </td>
                      <td>
                        <StatusBadge status={ev.status} />
                      </td>
                      <td className="alu-num">
                        {ev.rsvp_going_count ?? 0} / {ev.rsvp_waitlist_count ?? 0}
                        {ev.my_rsvp_status ? (
                          <div className="mt-1">
                            <StatusBadge status={ev.my_rsvp_status} />
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void openRsvpRoster(ev)}
                          >
                            Roster
                          </button>
                          {ev.status === "proposed" ? (
                            <>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-primary"
                                onClick={() => void handleProposalDecision(ev.id, "approve")}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-danger"
                                onClick={() => void handleProposalDecision(ev.id, "decline")}
                              >
                                Decline
                              </button>
                            </>
                          ) : null}
                          {ev.status === "draft" || ev.status === "approved" ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-gold"
                              onClick={() => void handleStatusChange(ev.id, "published")}
                            >
                              Publish
                            </button>
                          ) : null}
                          {ev.status === "published" ? (
                            <>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-primary"
                                onClick={() => void handleRsvp(ev.id)}
                              >
                                RSVP
                              </button>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-danger"
                                onClick={() => void handleCancelRsvp(ev.id)}
                              >
                                Cancel RSVP
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <ModalShell
        open={Boolean(selectedEvent)}
        title={selectedEvent ? `RSVP Roster & Attendance · ${selectedEvent.title}` : "RSVP Roster"}
        onClose={() => setSelectedEvent(null)}
      >
        {rsvpsLoading ? (
          <LoadingBlock label="Loading RSVP roster..." />
        ) : rsvps.length === 0 ? (
          <EmptyState title="No RSVPs yet" description="Alumni who RSVP to this event will appear here with going/waitlist status." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Alumnus</th>
                  <th>RSVP Status</th>
                  <th>Guests</th>
                  <th>Attendance</th>
                </tr>
              </thead>
              <tbody>
                {rsvps.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold text-[#10243D]">{r.full_name ?? r.profile_id ?? r.id}</td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="alu-num">{r.guest_count ?? 1}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={r.attended ? "verified" : "pending"} />
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-primary"
                          onClick={() => void handleAttendance(r.profile_id ?? r.id, !r.attended)}
                        >
                          {r.attended ? "Mark Absent" : "Check In"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
